"""First admin-only controlled staging: owner-attested, not automatic flag
telemetry. Explicitly pinned private record, no deployment route, no replay.
Review and execution are distinct. A private owner clearance and an actual
exclusive window are required; the CLI never creates them.
"""
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
import time
import urllib.parse
import urllib.request

ROOT=Path(__file__).resolve().parents[1]
B=runpy.run_path(str(ROOT/"tools/turni-staging-binding.py"))
N=B["N"];require=N["require"];r=N["r"]
TAB="Staging turni TEST 16-12-2026"
FLAGS=("TURNI_ENABLED_TEST","TURNI_PERFORMANCE_ENABLED_TEST","TURNI_EXTENDED_WRITE_TEST","TURNI_SYNC_ENABLED_TEST","TURNI_BELL_ENABLED_TEST","TURNI_BELL_CLIENT_TEST","TURNI_JOURNAL_EMAIL_TEST","TURNI_STAFF_JOURNAL_EMAIL_TEST","TURNI_NOTICE_EMAIL_TEST","TURNI_NOTICE_STAFF_EMAIL_TEST","TURNI_NOTICE_ANOMALIES_TEST")
EXPECTED={"central":61,"admin":82,"personal":75,"staff":37}
now=lambda:int(time.time()*1000)

def owner_review(v,commit,t):
    require(type(v) is dict and set(v)=={"environment","stageRole","commit","request","issued","expires","archive","configuration","exclusiveUse","recovery"},"owner_review_fields")
    require(v["environment"]=="TEST" and v["stageRole"]=="admin" and v["commit"]==commit and r["hexstr"](commit,40) and r["hexstr"](v["request"],32),"owner_review_scope")
    require(type(v["issued"]) is int and type(v["expires"]) is int and v["issued"]<=t<v["expires"] and 0<v["expires"]-v["issued"]<=1800000,"owner_review_expired")
    require(v["exclusiveUse"] is True and v["recovery"]=="owner_available_native_admin82_and_resume","owner_not_available")
    a=v["archive"]
    require(type(a) is dict and set(a)=={"environment","width","headerVerified","backupVerified","fingerprint","legacyDigest"} and a["environment"]=="TEST" and a["width"]==22 and a["headerVerified"] is True and a["backupVerified"] is True and all(r["hexstr"](a[k],64) for k in ("fingerprint","legacyDigest")),"owner_archive_evidence")
    c=v["configuration"]
    require(type(c) is dict and set(c)==set(N["ROLES"]) and all(type(x) is dict and set(x)==set(FLAGS) and all(f is None or f=="false" for f in x.values()) for x in c.values()),"owner_configuration_evidence")
    return {"archive":a,"configuration":c}

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kw):raise ValueError("redirect_blocked")

class Paced:
    """One attempt per request. Separate conservative Script and Docs pacing,
    budget and hard expiry. No retry following 429 or uncertain mutation."""
    def __init__(self,deadline=None,*,clock=time.monotonic,sleep=time.sleep,wall=now,send=None):
        self.deadline,self.clock,self.sleep,self.wall=deadline,clock,sleep,wall
        self.send=send or self._send
        self.last={};self.count={"script.googleapis.com":0,"docs.googleapis.com":0}
    @staticmethod
    def _send(method,url,token,body):
        req=urllib.request.Request(url,method=method,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json","Accept":"application/json"},data=None if body is None else json.dumps(body,separators=(",",":")).encode())
        with urllib.request.build_opener(NoRedirect()).open(req,timeout=25) as res:
            require(res.geturl()==url,"response_url_changed")
            result=json.load(res)
            require(type(result) is dict,"invalid_response")
            return result
    def __call__(self,method,url,token,body):
        p=urllib.parse.urlsplit(url)
        require(p.scheme=="https" and p.netloc in self.count and not p.fragment and method in ("GET","PUT","POST") and (body is None)==(method=="GET"),"transport_scope")
        require(isinstance(token,str) and bool(token) and not any(c.isspace() for c in token),"invalid_token")
        host=p.netloc
        require(self.count[host]<({"script.googleapis.com":600,"docs.googleapis.com":180}[host]),"request_budget_exhausted")
        if host in self.last:self.sleep(max(0,1.5-(self.clock()-self.last[host])))
        require(self.deadline is None or self.wall()+30000<self.deadline,"window_budget_exhausted")
        self.last[host]=self.clock();self.count[host]+=1
        return self.send(method,url,token,body)

def register(doc,token,http):
    base="https://docs.googleapis.com/v1/documents/"+doc
    url=base+"?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS"
    def read():
        d=http("GET",url,token,None)
        require(d.get("documentId")==doc and d.get("title")==B["TITLE"] and bool(d.get("revisionId")),"register_identity")
        tabs=[t for t in B["walk"](d.get("tabs",[])) if t.get("tabProperties",{}).get("title")==TAB]
        require(len(tabs)==1,"register_tab")
        tab=tabs[0];tid=tab["tabProperties"]["tabId"]
        require(re.fullmatch(r"[A-Za-z0-9_.-]+",tid),"register_tab")
        chunks=[]
        for p in tab["documentTab"]["body"]["content"]:
            if "sectionBreak" in p and not chunks:continue
            require("paragraph" in p,"register_not_plain_text")
            for el in p["paragraph"]["elements"]:
                require(isinstance(el.get("textRun",{}).get("content"),str),"register_not_plain_text")
                chunks.append(el["textRun"]["content"])
        return tid,d["revisionId"],[l for l in "".join(chunks).splitlines() if l.strip()]
    return base,url,read

def docs_route(base,url,tab,token,http):
    def request(method,u,t,body):
        require(t==token,"journal_token")
        if method=="GET":require(u==url and body is None,"journal_read_route")
        else:
            require(method=="POST" and u==base+":batchUpdate" and type(body) is dict and set(body)=={"writeControl","requests"},"journal_write_route")
            w=body["writeControl"];req=body["requests"]
            require(type(w) is dict and set(w)=={"requiredRevisionId"} and bool(w["requiredRevisionId"]) and type(req) is list and len(req)==1 and set(req[0])=={"insertText"},"journal_cas")
            ins=req[0]["insertText"]
            require(set(ins)=={"endOfSegmentLocation","text"} and ins["endOfSegmentLocation"]=={"tabId":tab} and isinstance(ins["text"],str) and re.fullmatch(r"\nEVENT [^\n]+\n",ins["text"]),"journal_append_scope")
        return http(method,u,t,body)
    return request

class AdminWriter:
    """Second transport boundary: only the reviewed admin candidate, one
    version marker and exact native backup; no deployment route."""
    def __init__(self,base,token,plan,candidate,backup,http):
        require(plan.get("stageRole")=="admin" and plan["snapshots"]["admin"]["version"]==plan["snapshots"]["admin"]["headBackup"]==82,"admin_scope")
        self.token,self.http=token,http
        pack=lambda files:{"files":[{"name":n,"type":t,"source":v} for (n,t),v in sorted(files.items())]}
        self.steps=[("PUT",base+"/content",pack(candidate)),("POST",base+"/versions",{"description":"turni-stage:"+plan["request"]+":admin"}),("PUT",base+"/content",pack(backup))]
        self.attempted=0;self.failed=False
    def __call__(self,method,url,token,body):
        require(not self.failed and self.attempted<len(self.steps) and token==self.token and (method,url,body)==self.steps[self.attempted],"admin_write_scope")
        self.attempted+=1
        try:return self.http(method,url,token,body)
        except Exception:
            self.failed=True;raise

def candidate_check(p,initial,inventories,candidates):
    require(p.get("stageRole")=="admin" and all(max(inventories[x])==EXPECTED[x] for x in N["ROLES"]),"inventory_baseline_drift")
    require(initial["admin"].editor==initial["admin"].published and initial["personal"].editor==initial["personal"].published,"unexpected_editor_delta")
    require({x:len(p["targets"][x]["units"]) for x in N["ROLES"]}=={"central":13,"admin":2,"personal":2,"staff":4},"candidate_scope")
    require(candidates["admin"][("appsscript","JSON")]==initial["admin"].editor[("appsscript","JSON")],"manifest_changed")
    js=r"""
const fs=require('node:fs'),vm=require('node:vm');
try{
 const x=JSON.parse(fs.readFileSync(0,'utf8'));
 const ss=Object.entries(x.units).filter(([k])=>k.endsWith('|SERVER_JS')).map(([,s])=>s);
 for(const s of ss)new vm.Script(s);
 new vm.Script(ss.join('\n;\n'));
 for(const k of x.changed.filter(k=>k.endsWith('|HTML'))){
  const h=x.units[k];if(h.lastIndexOf('<script>')<0||h.lastIndexOf('</script>')<0)throw Error('script');
  new vm.Script(h.slice(h.lastIndexOf('<script>')+8,h.lastIndexOf('</script>')));
 }
}catch(e){process.exitCode=1;}
"""
    proc=subprocess.run(["node","-e",js],cwd=ROOT,input=json.dumps({"units":N["flat"](candidates["admin"]),"changed":p["targets"]["admin"]["units"]}),text=True,capture_output=True,timeout=30,env={"PATH":os.environ["PATH"]})
    require(proc.returncode==0,"candidate_syntax")

def running(ctl):
    s=ctl.status()
    require(s["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and s["request"] is None and not s["expired"] and not(s["active"] and s["active"]["stale"]),"maintenance_not_running")
    return s

def main():
    require(os.environ.get("GITHUB_REF")=="refs/heads/dev-ottimizzazione" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","wrong_run")
    require(sys.argv[1:] in (["--review"],["--stage"],["--check-admin"]),"invalid_command")
    command=sys.argv[1]
    commit=subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip()
    delta=runpy.run_path(str(ROOT/"tools/test-editor-delta-review.py"))
    adapter=delta["a"];inv=delta["i"]
    old=runpy.run_path(str(ROOT/"tools/approval-test-scoped-release.py"))
    doc,dt=old["docs_access"]()
    project=inv.oauth("PROJECT_TOKEN",inv.SCOPES["TEST"]);deploy=inv.oauth("DEPLOY_TOKEN",inv.DEPLOY_SCOPE)
    ids={role:os.environ["ID_"+role.upper()].strip() for role in N["ROLES"]}
    pace=Paced()
    base,url,read=register(doc,dt,pace)
    tab,revision,lines=read()
    stage=runpy.run_path(str(ROOT/"tools/promotion-stage-transport.py"))
    reader=N["staging_reader"](adapter.GoogleAdapter,ids,stage["StageTransport"](ids,project,project,deploy,write_gate=lambda *_:False,request=pace))
    mt=runpy.run_path(str(ROOT/"tools/notification-maintenance-transport.py"))
    target=reader._target("central")
    ctl=B["M"]["Controller"](os.environ["MAINT_KEY"],mt["Transport"](target,ids["central"],59))
    s=running(ctl)
    if command=="--check-admin":
        require(not lines,"register_not_empty")
        a=reader.observe("admin");inventory=N["inventory"](reader,"admin")
        require(a.version==82 and max(inventory)==82 and a.editor==a.published==reader.read_version("admin",82),"admin_backup_drift")
        running(ctl)
        print("ADMIN_CONTROLLED_READ_OK web82 head82 backup82 register_empty signed_running script_GET",pace.count["script.googleapis.com"],flush=True)
        return
    require(lines and lines[0].startswith("OWNER_REVIEW "),"owner_review_missing")
    owner=json.loads(lines[0][13:]);ev=owner_review(owner,commit,now());pace.deadline=owner["expires"]
    require(r["hashtext"](reader._identity("staff").get("parentId",""))==ev["archive"]["fingerprint"],"owner_archive_identity")
    if command=="--review":require(len(lines)==1,"review_tab_not_fresh")
    else:
        require(len(lines)==4 and lines[1].startswith("EXECUTION ") and lines[2]==B["HEADER"] and lines[3].startswith("CLEARANCE "),"execution_tab_not_fresh")
    p,initial,backups,inventories,candidates=N["build"](reader,{"environment":"TEST","commit":commit,"request":owner["request"],"stageRole":"admin","expires":owner["expires"],"now":now(),"guard":s,**ev},review=True)
    candidate_check(p,initial,inventories,candidates)
    running(ctl)
    require(read()==(tab,revision,lines),"review_register_changed")
    if command=="--review":
        print("ADMIN_STAGING_REVIEW_OK fingerprint",p["fingerprint"],"admin web82 head82 scope2 no_publication",flush=True)
        return
    launch=json.loads(lines[1][10:]);approval=json.loads(lines[3][10:])
    require(launch=={"workflowCommit":os.environ.get("GITHUB_SHA"),"request":p["request"],"fingerprint":p["fingerprint"]} and r["hexstr"](launch["workflowCommit"],40),"execution_pin")
    B["approval_check"](p,approval,now())
    require(p["expires"]-now()>=900000,"insufficient_window_before_pause")
    journal=B["Journal"](doc,tab,TAB,dt,docs_route(base,url,tab,dt,pace),p,approval,revision,owner_prefix=lines[:2])
    writer=AdminWriter(reader._base("admin"),project,p,candidates["admin"],backups["admin"],pace)
    native=N["Native"](reader,initial,backups,inventories,candidates,p,project,writer)
    def evidence():
        # This is explicitly a current, time-bounded OWNER attestation,
        # not direct reads of ScriptProperties. Re-read the exact private
        # record and chain every time; no claim of continuous telemetry.
        journal.read()
        return owner_review(owner,commit,now())
    def recovery_ready(plan):
        if plan!=p or not journal.authorized():return False
        evidence()
        return reader.read_version("admin",82)==backups["admin"]
    print("ADMIN_STAGING_BOUND exact reviewed plan; owner-attested window; no deployment",flush=True)
    result=B["execute_bound"](native,journal,ctl,evidence,recovery_ready)
    require(writer.attempted==3 and result["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE"),"stage_final_unconfirmed")
    print("ADMIN_STAGING_COMPLETE native_candidate_verified original_head82 restored web82 unchanged signed_running; owner archive and flag closeout required",flush=True)

if __name__=="__main__":
    try:main()
    except Exception as e:
        reason=str(e) if isinstance(e,ValueError) and re.fullmatch(r"[a-z_]{1,70}",str(e)) else type(e).__name__
        code=getattr(e,"code",None)
        print("ADMIN_STAGING_STOP",reason,code if type(code) is int else "","no replay; if pause attempted reconcile before any mutation",flush=True)
        sys.exit(1)
