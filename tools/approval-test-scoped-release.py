"""Approval-only TEST release. No changes to the general coordinated gate.
Untouched central/staff HEADs are checked against their reviewed backups,
never aligned or published. The two changed portals must have aligned HEAD.
"""
import copy,json,os,re,runpy,subprocess,sys,time,base64,tempfile,urllib.request,urllib.parse
from pathlib import Path
m=runpy.run_path(str(Path(__file__).with_name("test-release-materializer.py")))
q=m["q"];b=q.b;a=b.a;i=a.inventory;c=b.c;j=b.j;require=b.require
PIN="ab90509bf25a0710beb36144d97410a10fa4b7ed"
ORDER=("admin","personal")
ALL=("central","admin","personal","staff")
VERSIONS={"central":59,"admin":81,"personal":74,"staff":35}
APPROVAL_TITLE="Autorizzazione hotfix TEST"
EMAIL="marianna-release-test@marianna-automazione-dev.iam.gserviceaccount.com"
now=lambda:int(time.time()*1000)

def materialize(adapter):
    m["exact_commit"](PIN)
    initial={r:adapter.observe(r) for r in ALL}
    for r,s in initial.items():
        digest=m["boot"].WEB_DIGEST if r=="central" else a.TEST_DIGESTS[r]
        require(s.version==VERSIONS[r] and i.digest(s.published)==digest,"baseline_drift")
        if r=="central":
            m["reconciliation"](adapter.read_version(r,55),adapter.read_version(r,58),s.published,s.editor)
        elif r=="staff":
            require(adapter.read_version(r,37)==s.editor,"staff_backup_drift")
        else:
            require(s.editor==s.published,"unreconciled_changed_portal")
            require(adapter.read_version(r,s.version)==s.published,"backup_drift")
    web={r:{"|".join(k):v for k,v in s.published.items()} for r,s in initial.items()}
    js=r"""
const fs=require('node:fs'),vm=require('node:vm'),C=require('./tools/approval-hotfix-candidate.cjs');
const input=JSON.parse(fs.readFileSync(0,'utf8')),out={};
for(const r of ['admin','personal']){
 const anchor=r==='admin'?'function adminSamePrestazione_(':'function sameReviewItem_(';
 const keys=Object.keys(input[r]).filter(k=>k.endsWith('|HTML')&&input[r][k].includes(anchor));
 if(keys.length!==1)throw Error('scope');
 const k=keys[0],source=input[r][k],template=fs.readFileSync(r==='admin'?'backend/Admin.html':'backend/PonteMarianna.html','utf8');
 const target=(r==='admin'?C.patchAdmin:C.patchPersonal)(source,template);
 if(target===source)throw Error('empty');
 const scripts=[...target.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
 if(!scripts.length)throw Error('syntax');
 for(const [,s] of scripts)new vm.Script(s);
 out[r]={key:k,source:target};
}process.stdout.write(JSON.stringify(out));
"""
    # Run builder and DEV templates from the exact tested pin, not current HEAD.
    with tempfile.TemporaryDirectory() as td:
        root=Path(td)
        for path in ("tools/approval-hotfix-candidate.cjs","backend/Admin.html","backend/PonteMarianna.html"):
            dest=root/path;dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_bytes(m["git"]("show",PIN+":"+path))
        p=subprocess.run(["node","-e",js],input=json.dumps(web),text=True,capture_output=True,cwd=root,env={"PATH":os.environ["PATH"]},timeout=30)
    require(p.returncode==0,"candidate_build_failed")
    result=json.loads(p.stdout);require(set(result)==set(ORDER),"candidate_scope")
    updated={r:copy.deepcopy(s.published) for r,s in initial.items()}
    approved={}
    for r in ORDER:
        k=tuple(result[r]["key"].split("|"))
        require(len(k)==2 and k[1]=="HTML" and k in updated[r],"candidate_unit")
        updated[r][k]=result[r]["source"];approved[r]={k}
    validate(initial,updated,approved)
    return initial,updated,approved

def rows_for(initial):
    return {r:{"backup":None,"release":s.version,"phase":"published_verified","project":s.project_fingerprint,"deployment":s.deployment_fingerprint,"metadata":j.digest(s.deployment_metadata)} for r,s in initial.items()}

def validate(initial,updated,approved):
    require(set(initial)==set(updated)==set(ALL) and set(approved)==set(ORDER),"invalid_scope")
    require(len({s.project_fingerprint for s in initial.values()})==4 and len({s.deployment_fingerprint for s in initial.values()})==4,"duplicate_target")
    for r in ALL:
        s=initial[r]
        require(s.version==VERSIONS[r],"baseline_version")
        if r not in ORDER:require(updated[r]==s.published,"untouched_role_changed")
        else:require(len(approved[r])==1 and all(k[1]=="HTML" for k in approved[r]),"not_single_html")
    rows=rows_for(initial)
    c.validate_scope({r:initial[r] for r in ORDER},{r:updated[r] for r in ORDER},approved,ORDER,{r:rows[r] for r in ORDER},metadata_digest=j.digest)

def fingerprint(initial,updated,approved):
    return j.digest({r:{"version":s.version,"project":s.project_fingerprint,"deployment":s.deployment_fingerprint,"metadata":j.digest(s.deployment_metadata),"web":i.digest(s.published),"head":i.digest(s.editor),"candidate":i.digest(updated[r]),"units":[list(k) for k in sorted(approved.get(r,()))]} for r,s in initial.items()})

def verify_final(adapter,initial,updated,rows):
    for r in ALL:
        old=initial[r]
        require(c.expected(adapter.observe(r),old,rows[r]["release"],updated[r],updated[r] if r in ORDER else old.editor),"final_readback_failed")
        require(adapter.read_version(r,old.version)==old.published,"native_backup_changed")
    return True

class ScopedAdapter:
    """Expose exactly two approved roles to the unchanged core. All durable
    checkpoints and publication gates still contain all four real snapshots."""
    def __init__(self,adapter,rows):self.adapter,self.rows=adapter,rows
    def __getattr__(self,key):return getattr(self.adapter,key)
    def full(self,subset):
        require(set(subset)==set(ORDER) and all(subset[r]==self.rows[r] for r in ORDER),"scope_checkpoint_mismatch")
        return copy.deepcopy(self.rows)
    def checkpoint(self,subset):return self.adapter.checkpoint(self.full(subset))
    def verify_publication(self,gates,subset):return self.adapter.verify_publication(gates,self.full(subset))

def execute(adapter,initial,updated,approved,rows,gates,gate,sleep=time.sleep):
    validate(initial,updated,approved)
    result=c.execute(ScopedAdapter(adapter,rows),{r:initial[r] for r in ORDER},{r:updated[r] for r in ORDER},approved,ORDER,{r:rows[r] for r in ORDER},gates,metadata_digest=j.digest,maintenance_check=gate,sleep=sleep)
    require(result["status"]=="PUBLISHED_AWAITING_LIVE_CHECKS" and result["journal"]=={r:rows[r] for r in ORDER},"scoped_release_incomplete")
    return verify_final(adapter,initial,updated,rows)

def docs_access():
    cfg=json.loads(os.environ["JOURNAL_CREDENTIALS"])
    require(cfg.get("type")=="service_account" and cfg.get("client_email")==EMAIL and cfg.get("token_uri")=="https://oauth2.googleapis.com/token","invalid_test_service_identity")
    enc=lambda x:base64.urlsafe_b64encode(x).rstrip(b"=")
    ts=int(time.time())
    claims={"iss":EMAIL,"scope":"https://www.googleapis.com/auth/documents","aud":"https://oauth2.googleapis.com/token","iat":ts,"exp":ts+600}
    signed=b".".join(enc(json.dumps(x,separators=(",",":")).encode()) for x in ({"alg":"RS256","typ":"JWT"},claims))
    with tempfile.NamedTemporaryFile(mode="w") as f:
        f.write(cfg["private_key"]);f.flush()
        signature=subprocess.run(["openssl","dgst","-sha256","-sign",f.name],input=signed,capture_output=True,check=True).stdout
    data=urllib.parse.urlencode({"grant_type":"urn:ietf:params:oauth:grant-type:jwt-bearer","assertion":(signed+b"."+enc(signature)).decode()}).encode()
    with urllib.request.urlopen(urllib.request.Request("https://oauth2.googleapis.com/token",data=data),timeout=25) as res:token=json.load(res)["access_token"]
    doc=os.environ["JOURNAL_DOC_ID"].strip()
    require(re.fullmatch(r"[A-Za-z0-9_-]+",doc) is not None,"invalid_journal")
    return doc,token

def private_approval(doc,token,binding):
    # Owner records independent approval in a separate tab. Runner appends
    # only to the first journal tab through DocsTransport; no approval writes.
    d=b.p.stage.http("GET","https://docs.googleapis.com/v1/documents/"+doc+"?includeTabsContent=true",token,None)
    require(d["documentId"]==doc and d["title"]==j.TITLE,"wrong_test_journal")
    tabs=d.get("tabs",[])
    require(len(tabs)==2 and tabs[1]["tabProperties"]["title"]==APPROVAL_TITLE,"approval_tab_missing")
    text="".join(e.get("textRun",{}).get("content","") for p in tabs[1]["documentTab"]["body"]["content"] for e in p.get("paragraph",{}).get("elements",[]))
    r=json.loads(text.strip())
    require(set(r)==set(binding)|{"issued","expires"} and all(r[k]==v for k,v in binding.items()),"approval_scope_mismatch")
    require(type(r["issued"]) is int and type(r["expires"]) is int and r["issued"]<=now()<r["expires"] and 0<r["expires"]-r["issued"]<=1800000,"approval_expired")
    return r

def main():
    require(os.environ.get("GITHUB_REF")=="refs/heads/dev-ottimizzazione" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","wrong_branch_or_attempt")
    require(sys.argv[1:] in (["--preflight"],["--publish"]),"invalid_command")
    ids={r:os.environ["ID_"+r.upper()].strip() for r in ALL}
    proj=i.oauth("PROJECT_TOKEN",i.SCOPES["TEST"]);dep=i.oauth("DEPLOY_TOKEN",i.DEPLOY_SCOPE)
    tokens=(proj,proj,dep)
    reader=a.GoogleAdapter("TEST",ids,b.p.stage.StageTransport(ids,*tokens,write_gate=lambda *_:False))
    initial,updated,approved=materialize(reader)
    digest=fingerprint(initial,updated,approved)
    rows=rows_for(initial)
    # Controller tied to verified central deployment, no change to guard.
    boot=m["boot"]; target=reader._last["central"][1]
    ctl=q.m.Controller(os.environ["MAINT_KEY"],boot.mt.Transport(target,ids["central"],59))
    status=ctl.status()
    require(status["state"] in ("RUNNING_IDLE","RUNNING_ACTIVE") and not(status["active"] and status["active"]["stale"]),"maintenance_not_ready")
    doc,token=docs_access()
    ro=b.DocsTransport(doc,token,authorize=lambda:False)
    base_journal=j.TestJournal(doc,"0"*32,PIN,ro)
    require(base_journal.read() is None,"existing_release_requires_reconciliation")
    print("APPROVAL_SCOPED_BASELINE_OK 59/81/74/35; candidate",digest,flush=True)
    if sys.argv[1]=="--preflight":
        print("APPROVAL_SCOPED_PREFLIGHT_OK; no publication or mutation",flush=True);return
    request=os.environ["RELEASE_REQUEST"]
    require(re.fullmatch(r"[a-f0-9]{32}",request) is not None,"invalid_request")
    binding={"operation":"TEST_APPROVAL_HOTFIX","environment":"TEST","candidate":PIN,"digest":digest,"request":request,"executor":m["git"]("rev-parse","HEAD").decode().strip(),"evidence":"49571560381-49571647028-49575916502"}
    record=private_approval(doc,token,binding)
    def authorized():
        return private_approval(doc,token,binding)==record
    transport=b.DocsTransport(doc,token,authorize=authorized)
    journal=j.TestJournal(doc,request,PIN,transport)
    require(journal.read() is None,"journal_not_empty")
    last=None;sequence=0;current_gate=None
    def persist(phase):
        nonlocal last,sequence
        require(authorized() and journal.read()==last,"journal_or_approval_changed")
        entry={"request":request,"expires":record["expires"],"sequence":sequence+1,"phase":phase,"journal":copy.deepcopy(rows)}
        require(journal.append(entry) and journal.read()==entry,"checkpoint_not_confirmed")
        last=entry;sequence+=1
        return True
    def gate():
        return authorized() and current_gate is not None and current_gate() is True
    def checkpoint(snapshot):
        require(snapshot==rows and gate(),"scope_or_gate_changed")
        return persist("release_checkpoint")
    def permit(role,action):
        phase={"editor":"editor_attempt","version":"version_attempt","pointer":"pointer_attempt"}.get(action)
        return bool(role in ORDER and phase and last and last["phase"]=="release_checkpoint" and last["journal"]==rows and rows[role]["phase"]==phase and journal.read()==last and gate())
    adapter=b.factory(ids=ids,tokens=tokens,initial=initial,updated=updated,approved=approved,rows=rows,verify_authorization=gate,sleep=time.sleep)(checkpoint,permit)
    def publish(g):
        nonlocal current_gate
        current_gate=g
        return execute(adapter,initial,updated,approved,rows,record,gate)
    def verify_baseline():
        return authorized() and all(adapter.observe(r)==initial[r] for r in ALL)
    def verify_release():
        return gate() and verify_final(adapter,initial,updated,rows)
    def phase(name):
        require(authorized(),"approval_changed")
        if name=="resume_attempt":require(gate(),"maintenance_lost")
        return persist(name)
    final=q.m.guarded_release(ctl,request,record["expires"],verify_baseline=verify_baseline,publish=publish,verify_release=verify_release,checkpoint=phase,clock=now)
    print("APPROVAL_TEST_PUBLISHED",rows["admin"]["release"],rows["personal"]["release"],"central 59 staff 35",final["state"],flush=True)

if __name__=="__main__":
    try:main()
    except Exception as e:
        reason=str(e) if isinstance(e,ValueError) and re.fullmatch(r"[a-z_]{1,70}",str(e)) else type(e).__name__
        print("APPROVAL_TEST_STOP",reason,"reconcile before retry",flush=True);sys.exit(1)
