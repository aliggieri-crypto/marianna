"""Temporary owner-editor diagnostic, central TEST only. Never publish, pause or change flags.

One private, request-bound journal tab; no reuse of prior release clearances.
Install one owner-checked helper in the central editor only; restore only the exact temporary
state from the independently read native backup. No automatic PUT replay.
"""
import copy
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
import time
import urllib.parse

ROOT=Path(__file__).resolve().parents[1]
TITLE="Marianna - registro tecnico rilascio TEST"
HEADER="MARIANNA TURNI CENTRAL TEST DIAGNOSTIC V1"
TAB="Diagnostica corretta solo ponte TEST 16-12-2026"
UNIT="TurniStageOwnerProbePrivateTest|SERVER_JS"
ROLES=("central",)
READ_ROLES=("central","admin","personal","staff")
VERSIONS={"central":59}
BACKUPS={"central":60}
APPROVAL_KEYS={"environment","operation","request","commit","owner","issued","installUntil","versions","backups","restoreAllowed"}

def require(ok,code):
    if not ok: raise ValueError(code)

def canonical(value):
    return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(",",":"))

def hashtext(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()

def hexstr(s,n):
    return isinstance(s,str) and re.fullmatch("[a-f0-9]{"+str(n)+"}",s) is not None

def flat(files):
    require(all("|" not in n and "|" not in t and isinstance(v,str) for (n,t),v in files.items()),"invalid_source_map")
    return {n+"|"+t:v for (n,t),v in files.items()}

def source_digest(files):
    return hashtext(json.dumps(sorted(flat(files).items()),ensure_ascii=False,separators=(",",":")))

def unflat(files):
    require(type(files) is dict and all(k.count("|")==1 and isinstance(v,str) for k,v in files.items()),"invalid_flat_source")
    return {tuple(k.split("|")):v for k,v in files.items()}

def approval_check(a,request,commit,now,install=False):
    require(type(a) is dict and set(a)==APPROVAL_KEYS and a["environment"]=="TEST" and a["operation"]=="TEMPORARY_CENTRAL_OWNER_DIAGNOSTIC","approval_scope")
    require(a["request"]==request and hexstr(request,32) and a["commit"]==commit and hexstr(commit,40),"approval_binding")
    require(a["versions"]==VERSIONS and a["backups"]==BACKUPS and a["restoreAllowed"] is True,"approval_versions")
    require(isinstance(a["owner"],str) and a["owner"]==a["owner"].strip().lower() and "@" in a["owner"],"approval_owner")
    require(type(a["issued"]) is int and type(a["installUntil"]) is int and 0<a["installUntil"]-a["issued"]<=7200000 and a["issued"]<=now,"approval_window")
    if install: require(now<a["installUntil"],"approval_expired")
    return a

def flatten_tabs(tabs):
    for tab in tabs:
        yield tab
        yield from flatten_tabs(tab.get("childTabs",[]))

class Journal:
    def __init__(self,doc,token,http,request,commit):
        require(isinstance(doc,str) and re.fullmatch(r"[A-Za-z0-9_-]+",doc),"invalid_document")
        self.doc,self.token,self.http,self.request,self.commit=doc,token,http,request,commit
        self.base="https://docs.googleapis.com/v1/documents/"+doc
        self.approval=None
        self.tab_id=None
        self.failed=False
    def read(self):
        data=self.http("GET",self.base+"?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS",self.token,None)
        require(data.get("documentId")==self.doc and data.get("title")==TITLE,"wrong_journal")
        tabs=[t for t in flatten_tabs(data.get("tabs",[])) if t.get("tabProperties",{}).get("title")==TAB]
        require(len(tabs)==1,"diagnostic_tab_missing_or_duplicate")
        t=tabs[0];tid=t["tabProperties"]["tabId"]
        require(self.tab_id in (None,tid),"journal_tab_changed")
        self.tab_id=tid
        body=t["documentTab"]["body"]["content"]
        text="".join(e.get("textRun",{}).get("content","") for p in body for e in p.get("paragraph",{}).get("elements",[]))
        lines=[l for l in text.splitlines() if l.strip()]
        require(len(lines)>=2 and lines[0]==HEADER and lines[1].startswith("CLEARANCE "),"invalid_diagnostic_journal")
        a=json.loads(lines[1][10:]);approval_check(a,self.request,self.commit,int(time.time()*1000))
        require(self.approval is None or a==self.approval,"approval_changed")
        self.approval=copy.deepcopy(a)
        records=[];prev=hashtext(canonical(a))
        for line in lines[2:]:
            require(line.startswith("CHECKPOINT "),"unexpected_journal_text")
            record=json.loads(line[11:])
            require(set(record)=={"seq","previous","request","role","phase","plan","editorUrl","digest"},"journal_fields")
            body_record={k:v for k,v in record.items() if k!="digest"}
            require(record["seq"]==len(records)+1 and record["previous"]==prev and record["request"]==self.request and record["role"] in ROLES and hashtext(canonical(body_record))==record["digest"],"journal_chain")
            plan_check(record["plan"],self.request,self.commit,record["role"])
            prior=[r for r in records if r["role"]==record["role"]]
            require(not prior or all(r["plan"]==record["plan"] and r["editorUrl"]==record["editorUrl"] for r in prior),"journal_plan_changed")
            phases=[r["phase"] for r in prior]
            phase=record["phase"]
            require((phase=="install_intent" and not phases) or
                    (phase=="installed" and phases==["install_intent"]) or
                    (phase=="restore_intent" and phases in (["install_intent"],["install_intent","installed"])) or
                    (phase=="restored" and phases in (["install_intent"],["install_intent","installed"],["install_intent","restore_intent"],["install_intent","installed","restore_intent"])),"journal_transition")
            records.append(record);prev=record["digest"]
        require(isinstance(data.get("revisionId"),str) and type(body[-1].get("endIndex")) is int,"journal_revision")
        return records,data["revisionId"],body[-1]["endIndex"]-1
    def append(self,expected,role,phase,plan,editor_url):
        require(not self.failed,"journal_requires_reconciliation")
        try:
            require(role=="central","unexpected_role")
            plan_check(plan,self.request,self.commit,role)
            records,revision,index=self.read();require(records==expected,"journal_changed")
            record={"seq":len(records)+1,"previous":records[-1]["digest"] if records else hashtext(canonical(self.approval)),"request":self.request,"role":role,"phase":phase,"plan":copy.deepcopy(plan),"editorUrl":editor_url}
            record["digest"]=hashtext(canonical(record))
            payload={"writeControl":{"requiredRevisionId":revision},"requests":[{"insertText":{"endOfSegmentLocation":{"tabId":self.tab_id},"text":"\nCHECKPOINT "+canonical(record)+"\n"}}]}
            self.http("POST",self.base+":batchUpdate",self.token,payload)
            after,_,_=self.read();require(after==records+[record],"journal_readback")
            return after
        except Exception:
            self.failed=True
            raise

def plan_check(p,request,commit,role):
    require(type(p) is dict and p.get("environment")=="TEST" and p.get("operation")=="TURNI_PRIVATE_DIAGNOSTIC" and p.get("executionMode")=="OWNER_EDITOR_ONLY" and p.get("executable") is False and p.get("requiresSeparateAuthorization") is True,"wrong_diagnostic_plan")
    require(p.get("request")==request and p.get("commit")==commit and p.get("role")==role and p.get("version")==VERSIONS[role] and p.get("headBackup")==BACKUPS[role] and p.get("unit")==UNIT,"plan_binding")
    require(all(hexstr(p.get(k),64) for k in ("project","deployment","metadata","web","head","temporaryDigest","fingerprint")),"plan_digest_format")
    require(p["head"]!=p["temporaryDigest"],"empty_diagnostic")
    require(type(p.get("createdAt")) is int and type(p.get("expires")) is int and 0<p["expires"]-p["createdAt"]<=1800000,"plan_expiry")
    # JavaScript plan fingerprint is independently checked by the generator;
    # every private journal record also binds the exact plan via canonical hash.
    return p

def metadata_digest(s):
    return hashtext(canonical(s.deployment_metadata))

def observed_state(s,p):
    if s.project_fingerprint!=p["project"] or s.deployment_fingerprint!=p["deployment"] or metadata_digest(s)!=p["metadata"] or s.version!=p["version"] or source_digest(s.published)!=p["web"]:
        return "pointer_drift"
    h=source_digest(s.editor)
    if h==p["head"]:return "original"
    if h==p["temporaryDigest"]:return "temporary"
    return "unknown"

def make_plan(s,backup,role,creator,archive,request,commit,now):
    require(role=="central","unexpected_role")
    b={"environment":"TEST","role":role,"owner":hashtext(creator),"project":s.project_fingerprint}
    if role=="central":
        headers=["ID prestazione","Data inserimento","Data servizio","ID persona","Persona","Ora inizio","Ora fine","Ore","Attività","Mezzo","Costo biglietti (€)","Forfait (€)","Compenso ore (€)","Totale (€)","Stato verifica","Segnalazione duplicato","Fonte registrazione","ID utente approvatore","Data approvazione","Note","ID saldo","Stato pagamento"]
        b.update(archive=hashtext(archive),headers=headers)
    inp={"environment":"TEST","commit":commit,"request":request,"role":role,"binding":b,"observed":{"project":s.project_fingerprint,"deployment":s.deployment_fingerprint,"metadata":metadata_digest(s),"version":s.version,"web":flat(s.published),"head":flat(s.editor)},"backup":{"verified":True,"version":BACKUPS[role],"digest":source_digest(backup),"source":flat(backup)},"now":now,"expires":now+1800000}
    js="""const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm');try{const input=JSON.parse(fs.readFileSync(0,'utf8'));const D=require('./modules/turni/staging-manual-diagnostic');const r=D.prepare(input,s=>crypto.createHash('sha256').update(s).digest('hex'));new vm.Script(r.temporary[D.unit]);process.stdout.write(JSON.stringify(r));}catch(e){process.exitCode=1;}"""
    proc=subprocess.run(["node","-e",js],cwd=ROOT,input=json.dumps(inp,ensure_ascii=False),text=True,capture_output=True,timeout=30)
    require(proc.returncode==0,"diagnostic_generation_failed")
    r=json.loads(proc.stdout);p=plan_check(r["plan"],request,commit,role);temp=unflat(r["temporary"]);restore=unflat(r["restore"])
    require(restore==backup==s.editor and set(temp)==set(restore)|{tuple(UNIT.split("|"))} and all(temp[k]==v for k,v in restore.items()),"diagnostic_scope")
    require(source_digest(temp)==p["temporaryDigest"] and observed_state(s,p)=="original","diagnostic_digest")
    return p,temp

def install_one(adapter,journal,records,role,p,temp,editor_url,put):
    require(role=="central","unexpected_role")
    require(observed_state(adapter.observe(role),p)=="original","preinstall_drift")
    require(source_digest(adapter.read_version(role,p["headBackup"]))==p["head"],"preinstall_backup_drift")
    approval_check(journal.approval,journal.request,journal.commit,int(time.time()*1000),True)
    require(int(time.time()*1000)<p["expires"],"probe_expired")
    records=journal.append(records,role,"install_intent",p,editor_url)
    # Once only. On response uncertainty, reconcile using independent reads.
    try:put(role,temp)
    except Exception:print("DIAG_INSTALL_RESPONSE_UNCERTAIN",role,flush=True)
    require(observed_state(adapter.observe(role),p)=="temporary","install_readback_unconfirmed")
    records=journal.append(records,role,"installed",p,editor_url)
    print("DIAG_INSTALLED",role,flush=True)
    return records

def restore_all(adapter,journal,records,put):
    require(all(r.get("role")=="central" for r in records),"unexpected_role")
    for role in reversed(ROLES):
        prior=[r for r in records if r["role"]==role]
        if not prior:continue
        p=prior[0]["plan"];url=prior[0]["editorUrl"];phases=[r["phase"] for r in prior]
        current=observed_state(adapter.observe(role),p)
        if "restored" in phases:
            require(current=="original","restored_role_drift")
            continue
        if current=="original":
            records=journal.append(records,role,"restored",p,url)
            print("DIAG_RESTORED",role,"original_observed",flush=True);continue
        require(current=="temporary","restore_unknown_state")
        require("restore_intent" not in phases,"restore_attempt_pending_no_replay")
        backup=adapter.read_version(role,p["headBackup"])
        require(source_digest(backup)==p["head"],"restore_backup_drift")
        records=journal.append(records,role,"restore_intent",p,url)
        require(observed_state(adapter.observe(role),p)=="temporary","restore_state_changed")
        try:put(role,backup)
        except Exception:print("DIAG_RESTORE_RESPONSE_UNCERTAIN",role,flush=True)
        require(observed_state(adapter.observe(role),p)=="original","restore_readback_unconfirmed")
        records=journal.append(records,role,"restored",p,url)
        print("DIAG_RESTORED",role,"verified",flush=True)
    return records

def main(mode,request,commit):
    require(mode in ("INSTALL","RESTORE") and os.environ.get("GITHUB_REF")=="refs/heads/dev-ottimizzazione","wrong_execution_scope")
    require(hexstr(request,32) and hexstr(commit,40),"invalid_request")
    require(subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip()==commit,"candidate_commit_drift")
    existing=runpy.run_path(str(ROOT/"tools/approval-test-scoped-release.py"))
    b=existing["b"];a=b.a;i=a.inventory;http=b.p.stage.http
    doc,docs_token=existing["docs_access"]()
    journal=Journal(doc,docs_token,http,request,commit)
    records,_,_=journal.read()
    approval_check(journal.approval,request,commit,int(time.time()*1000),mode=="INSTALL")
    ids={r:os.environ["ID_"+r.upper()].strip() for r in READ_ROLES}
    project=i.oauth("PROJECT_TOKEN",i.SCOPES["TEST"]);deploy=i.oauth("DEPLOY_TOKEN",i.DEPLOY_SCOPE)
    reader=b.p.stage.StageTransport(ids,project,project,deploy,write_gate=lambda *_:False)
    adapter=a.GoogleAdapter("TEST",ids,reader)
    def put(role,files):
        require(role in ROLES,"unexpected_role")
        current,_,_=journal.read()
        require(current and current[-1]["role"]==role and current[-1]["phase"] in ("install_intent","restore_intent"),"missing_durable_intent")
        p=current[-1]["plan"];phase=current[-1]["phase"]
        wanted=p["temporaryDigest"] if phase=="install_intent" else p["head"]
        require(source_digest(files)==wanted,"write_payload_drift")
        state=observed_state(adapter.observe(role),p)
        require(state==("original" if phase=="install_intent" else "temporary"),"write_state_drift")
        def gate(r,op):
            if r!=role or op!="editor" or journal.read()[0]!=current:return False
            if phase=="install_intent":
                now=int(time.time()*1000)
                approval_check(journal.approval,request,commit,now,True)
                require(p["createdAt"]>=journal.approval["issued"] and now<p["expires"],"probe_expired")
            return True
        transport=b.p.stage.StageTransport(ids,project,project,deploy,write_gate=gate)
        payload={"files":[{"name":n,"type":t,"source":v} for (n,t),v in sorted(files.items())]}
        transport("project","PUT","https://script.googleapis.com/v1/projects/"+urllib.parse.quote(ids[role],safe="")+"/content",payload)
    # No pause/resume command is issued by this helper. The signed status
    # is read through the existing verified TEST deployment only.
    maint=runpy.run_path(str(ROOT/"tools/notification-maintenance.py"))
    mt=runpy.run_path(str(ROOT/"tools/notification-maintenance-transport.py"))
    def running():
        target=adapter._target("central")
        ctl=maint["Controller"](os.environ["MAINT_KEY"],mt["Transport"](target,ids["central"],59))
        state=ctl.status()
        require(state["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and state["request"] is None and not state["expired"] and not(state["active"] and state["active"]["stale"]),"maintenance_not_running")
    if mode=="RESTORE":
        restore_all(adapter,journal,records,put)
        running()
        print("DIAG_RESTORE_COMPLETE; no deployment, pause or archive writes",flush=True);return
    require(not records,"install_already_attempted")
    m=runpy.run_path(str(ROOT/"tools/test-release-materializer.py"))
    states={r:adapter.observe(r) for r in ROLES}
    native={r:adapter.read_version(r,BACKUPS[r]) for r in ROLES}
    require(all(states[r].version==VERSIONS[r] and native[r]==states[r].editor for r in ROLES),"baseline_or_backup_drift")
    require(i.digest(states["central"].published)==m["boot"].WEB_DIGEST and i.digest(states["central"].editor)==m["boot"].NEXT_HEAD_DIGEST,"native_source_drift")
    running()
    meta={r:adapter._identity(r) for r in ("central","staff")}
    owner=journal.approval["owner"]
    require(all(str(meta[r].get("creator",{}).get("email","")).strip().lower()==owner for r in ("central","staff")),"owner_identity_not_verified")
    archive=meta["staff"].get("parentId")
    require(isinstance(archive,str) and re.fullmatch(r"[A-Za-z0-9_-]+",archive),"archive_binding_missing")
    now=int(time.time()*1000)
    plans={r:make_plan(states[r],native[r],r,owner,archive,request,commit,now) for r in ROLES}
    # All temporary units are validated before the first durable intent.
    print("DIAG_CENTRAL_PLAN_VALIDATED",flush=True)
    try:
        for role in ROLES:
            p,temp=plans[role]
            url="https://script.google.com/home/projects/"+ids[role]+"/edit"
            running()
            records=install_one(adapter,journal,records,role,p,temp,url,put)
        running()
        print("DIAG_CENTRAL_OWNER_EDITOR_READY; no deployment, pause or archive writes",flush=True)
    except Exception:
        # Distinct exact restore is already within owner consent. Never replay
        # an uncertain install/restore PUT. If the private journal itself is
        # uncertain, stop and reconcile independently in a later GET.
        if not journal.failed:
            try:restore_all(adapter,journal,journal.read()[0],put)
            except Exception:print("DIAG_RECOVERY_REVIEW_REQUIRED",flush=True)
        raise

if __name__=="__main__":
    try:
        require(len(sys.argv)==4,"invalid_arguments")
        main(*sys.argv[1:])
    except Exception as e:
        reason=str(e) if isinstance(e,ValueError) and re.fullmatch(r"[a-z_]{1,70}",str(e)) else type(e).__name__
        print("DIAG_STOP",reason,"no automatic write replay",flush=True)
        sys.exit(1)
