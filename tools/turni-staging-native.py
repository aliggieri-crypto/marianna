"""Disabled TEST staging: reuse the existing native GoogleAdapter and HTTP
single-attempt transport. No credentials, CLI, pause, deployment or sheet
writes. The caller must supply a fresh independently authorized private CAS
journal, authenticated gate observations and a verified recovery path.
"""
import copy
import hashlib
import json
import os
from pathlib import Path
import runpy
import subprocess
import time
import urllib.parse

ROOT=Path(__file__).resolve().parents[1]
r=runpy.run_path(str(ROOT/"tools/turni-remote-release.py"))
release_core=runpy.run_path(str(ROOT/"tools/incremental-release-core.py"))
require=r["require"]
ROLES=r["ROLES"]
BASE=r["BASE"]
BACKUPS=r["BACKUPS"]
clone=copy.deepcopy

def flat(files):
    require(all(type(k) is tuple and len(k)==2 and all(type(x) is str and "|" not in x for x in k) and type(v) is str for k,v in files.items()),"invalid_source_map")
    return {"|".join(k):v for k,v in files.items()}

def source_digest(files):
    f=flat(files)
    # Identical to Stage.sourceDigest: JavaScript UTF-16 key order.
    keys=sorted(f,key=lambda k:k.encode("utf-16-be"))
    return r["hashtext"](json.dumps([[k,f[k]] for k in keys],ensure_ascii=False,separators=(",",":")))

def row(s):
    return {"project":s.project_fingerprint,"deployment":s.deployment_fingerprint,
            "metadata":r["hashtext"](r["canonical"](s.deployment_metadata)),
            "version":s.version,"web":source_digest(s.published),"head":source_digest(s.editor)}

def staging_reader(adapter_class,ids,request,*,sleep=time.sleep,compact_pointer=False):
    """TEST-only adapter: within one stable observation, read an immutable
    native version once. Both HEAD and deployment/identity observations remain
    independent. The cache is discarded on exit (also on errors); backup and
    candidate readbacks outside observe() always call Google independently.
    No cache is shared across roles, observations, runs or mutable resources.
    """
    require(type(compact_pointer) is bool,"invalid_compact_pointer")
    class Reader(adapter_class):
        def _target(self,role):
            # Prototype only: each _once still lists the pinned deployment
            # before reading HEAD and directly rereads it afterwards; observe
            # requires two consecutive matching complete observations.
            # Ordinary and fresh prewrite reads retain the original checks.
            if compact_pointer and getattr(self,"_stage_compact_active",False):
                return super()._list_target(role)
            return super()._target(role)
        def _observe_seeded(self,role,seed):
            require(getattr(self,"_stage_versions",None) is None,"nested_observation")
            self._stage_versions=clone(seed)
            self._stage_compact_active=bool(seed)
            try:
                return super().observe(role)
            finally:
                self._stage_compact_active=False
                self._stage_versions=None
        def observe(self,role):
            return self._observe_seeded(role,{})
        def observe_pinned(self,role,version,verified):
            # Opt-in prototype: only a previously independently verified
            # immutable version of this role may seed this observation.
            require(type(version) is int and version>0 and type(verified) is dict,"invalid_pinned_version")
            return self._observe_seeded(role,{(role,version):verified})
        def read_version(self,role,version):
            cache=getattr(self,"_stage_versions",None)
            if cache is None:return super().read_version(role,version)
            key=(role,version)
            if key not in cache:cache[key]=clone(super().read_version(role,version))
            return clone(cache[key])
    return Reader("TEST",ids,request,sleep=sleep)

def inventory(reader,role,*,large=False):
    require(type(large) is bool,"invalid_inventory_mode")
    items=[];seen=set();page=None
    for _ in range(100):
        params={"pageSize":100} if large else {}
        if page:params["pageToken"]=page
        suffix="/versions"+("?" + urllib.parse.urlencode(params) if params else "")
        result=reader._get(role,"project",suffix)
        for v in result.get("versions",[]):
            require(v.get("scriptId")==reader.ids[role],"version_identity_mismatch")
            items.append({"version":v["versionNumber"],"description":v.get("description","")})
        page=result.get("nextPageToken")
        if not page:break
        require(page not in seen,"pagination_cycle");seen.add(page)
    else:raise ValueError("pagination_limit")
    return r["inventory"](items)

JS=r"""
const fs=require('node:fs'),crypto=require('node:crypto'),J=require('./modules/turni/staging-journal'),S=require('./modules/turni/staging-plan'),C=require('./modules/turni/service-candidate');
const d=s=>crypto.createHash('sha256').update(s).digest('hex');
try{
 const x=JSON.parse(fs.readFileSync(0,'utf8'));
 if(x.op==='build'||x.op==='buildReview'){
  const sources=Object.fromEntries(C.files.map(n=>[n,fs.readFileSync('modules/turni/'+n,'utf8')]));
  const plan=(x.op==='build'?S.prepare:S.prepareReview)(x.input,sources,d);
  const web={},head={};for(const [role,o] of Object.entries(x.input.initial)){web[role]=o.web;head[role]=o.head;}
  const c=C.prepare(web,head,sources);
  process.stdout.write(JSON.stringify({plan,web:c.web}));
 }else if(x.op==='chain'){
  process.stdout.write(JSON.stringify(J.validateChain(x.plan,x.entries,d)));
 }else{
  if(!['review','intent','confirm','recovery'].includes(x.op))throw Error('operation');
  process.stdout.write(JSON.stringify(J[x.op](x.plan,x.gate,x.entries,x.all,d)));
 }
}catch(e){process.exitCode=1;}
"""

def evaluate(op,**data):
    # Private sources travel only through process stdin/stdout, never logs.
    proc=subprocess.run(["node","-e",JS],cwd=ROOT,input=json.dumps({"op":op,**data},ensure_ascii=False),
                        text=True,capture_output=True,timeout=30,env={"PATH":os.environ["PATH"]})
    require(proc.returncode==0,"stage_validation_failed")
    return json.loads(proc.stdout)

def build(reader,binding,*,review=False,large_inventory=False):
    """Materialize exact candidate from native TEST source. No mutation.
    binding supplies the independently authenticated archive, configuration
    and paused status; this function is not a source of those observations."""
    require(reader.environment=="TEST" and set(reader.ids)==set(ROLES),"wrong_environment")
    commit=subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip()
    require(binding.get("commit")==commit,"candidate_commit_drift")
    initial={};backups={};inventories={};inp={}
    for role in ROLES:
        s=reader.observe(role);inv=inventory(reader,role,large=large_inventory)
        backup=reader.read_version(role,BACKUPS[role])
        require(s.version==BASE[role] and backup==s.editor and reader.read_version(role,s.version)==s.published and BACKUPS[role] in inv and s.version in inv,"native_backup_drift")
        initial[role]=s;backups[role]=backup;inventories[role]=inv
        inp[role]={**row(s),"web":flat(s.published),"head":flat(s.editor),"latestVersion":max(inv)}
    proof={role:{"verified":True,"webVersion":s.version,"webDigest":source_digest(s.published),"headVersion":BACKUPS[role],"headDigest":source_digest(backups[role])} for role,s in initial.items()}
    material=evaluate("buildReview" if review else "build",input={**binding,"initial":inp,"backups":proof})
    candidates={role:{tuple(k.split("|")):v for k,v in files.items()} for role,files in material["web"].items()}
    return material["plan"],initial,backups,inventories,candidates

class Native:
    def __init__(self,reader,initial,backups,inventories,candidates,plan,project_token,http,*,reuse_verified_immutable=False,large_inventory=False):
        require(reader.environment=="TEST" and set(reader.ids)==set(ROLES) and len(set(reader.ids.values()))==4,"wrong_environment")
        require(plan.get("environment")=="TEST" and plan.get("operation")=="TURNI_DISABLED_STAGE" and r["hexstr"](plan.get("request"),32),"wrong_plan")
        require(plan.get("executable") is False and plan.get("releaseAllowed") is False and plan.get("writerAllowed") is False,"invalid_plan_gate")
        require(set(initial)==set(backups)==set(inventories)==set(candidates)==set(ROLES),"role_binding")
        self.reader=reader;self.initial=clone(initial);self.backups=clone(backups);self.inventories=clone(inventories);self.candidates=clone(candidates);self.plan=clone(plan)
        self.token=project_token;self.http=http;self.attempted=set()
        require(type(reuse_verified_immutable) is bool,"invalid_immutable_reuse")
        require(not reuse_verified_immutable or callable(getattr(reader,"observe_pinned",None)),"pinned_reader_required")
        # Disabled by default; live entrypoint does not select this mode.
        self.reuse_verified_immutable=reuse_verified_immutable
        require(type(large_inventory) is bool,"invalid_inventory_mode")
        self.large_inventory=large_inventory
        # The same exact unit-scope contract as incremental publication.
        # All candidate roles are checked, but stageRole still restricts
        # mutations and the original staging guards remain in force.
        approved={}
        for role in ROLES:
            units=plan["targets"][role].get("units")
            require(type(units) is list and units and all(type(k) is str and len(k.split("|"))==2 for k in units) and len(set(units))==len(units),"invalid_candidate_units")
            approved[role]={tuple(k.split("|")) for k in units}
        release_core["validate_source_scope"]({role:s.published for role,s in initial.items()},candidates,approved,ROLES)
        for role in ROLES:
            a=plan["snapshots"][role]
            require(initial[role].version==BASE[role] and a["headBackup"]==BACKUPS[role] and a["latestVersion"]==max(inventories[role]) and BACKUPS[role] in inventories[role] and BASE[role] in inventories[role],"baseline_binding")
            require(all(a[k]==v for k,v in row(initial[role]).items()) and backups[role]==initial[role].editor and source_digest(candidates[role])==plan["targets"][role]["web"],"source_binding")
            require(("appsscript","JSON") in candidates[role],"manifest_missing")
    def marker(self,role):
        return "turni-stage:"+self.plan["request"]+":"+role
    def observe_role(self,role,*,fresh=False):
        a=self.plan["snapshots"][role]
        reuse=self.reuse_verified_immutable and not fresh
        # The complete inventory and all mutable observations are still
        # freshly read. A changed pointer is not hidden by the pinned version.
        s=(self.reader.observe_pinned(role,a["version"],self.initial[role].published)
           if reuse else self.reader.observe(role))
        actual=row(s)
        require(all(actual[k]==a[k] for k in ("project","deployment","metadata","version","web")) and s.published==self.initial[role].published,"pointer_or_web_drift")
        old=self.inventories[role];current=inventory(self.reader,role,large=self.large_inventory)
        require(all(current.get(v)==label for v,label in old.items()),"inventory_baseline_drift")
        require(not any(label==self.marker(role) for label in old.values()),"marker_preexisting")
        extra={v:label for v,label in current.items() if v not in old}
        require(len(extra)<=1 and all(v>max(old) and label==self.marker(role) for v,label in extra.items()),"unexpected_native_version")
        require(a["headBackup"] in current and a["version"] in current,"native_backup_missing")
        backup=clone(self.backups[role]) if reuse else self.reader.read_version(role,a["headBackup"])
        require(backup==self.backups[role],"native_backup_drift")
        matches=[]
        for v,label in extra.items():
            f=self.reader.read_version(role,v)
            require(f==self.candidates[role],"candidate_readback_drift")
            matches.append({"marker":label,"version":v,"digest":source_digest(f),"independentReadback":True})
        return {**actual,"inventoryComplete":True,"headBackupVerified":True,"headBackup":a["headBackup"],"headBackupDigest":source_digest(backup),"latest":max(current),"matches":matches}
    def observe(self):
        return {role:self.observe_role(role) for role in ROLES}
    def mutate(self,entry,before,permit):
        role,op=entry["role"],entry["operation"]
        require(entry["kind"]=="INTENT" and entry["plan"]==self.plan["fingerprint"] and role in ROLES and (self.plan.get("stageRole",role)==role) and any(s["role"]==role and s["operation"]==op for s in self.plan["steps"]),"invalid_intent")
        require(op in ("STAGE_WEB_IN_EDITOR","CREATE_NATIVE_VERSION","RESTORE_ORIGINAL_HEAD"),"invalid_mutation")
        require((role,op) not in self.attempted,"write_already_attempted")
        require(self.observe_role(role,fresh=True)==before[role],"prewrite_role_drift")
        a=self.plan["snapshots"][role];o=before[role]
        if op=="STAGE_WEB_IN_EDITOR":
            require(o["head"]==a["head"] and not o["matches"],"stage_state_drift")
            files=self.candidates[role]
        elif op=="RESTORE_ORIGINAL_HEAD":
            require(o["head"]==self.plan["targets"][role]["web"] and len(o["matches"])==1,"restore_state_drift")
            files=self.backups[role]
        else:
            require(o["head"]==self.plan["targets"][role]["web"] and not o["matches"],"version_state_drift")
            files=None
        require(permit() is True,"mutation_not_permitted")
        self.attempted.add((role,op))
        if files is None:
            self.http("POST",self.reader._base(role)+"/versions",self.token,{"description":self.marker(role)})
        else:
            self.http("PUT",self.reader._base(role)+"/content",self.token,{"files":[{"name":n,"type":t,"source":v} for (n,t),v in sorted(files.items())]})
        # The response is never proof; execute() verifies native readback.

def execute(native,journal,gate,authorize,recovery_ready,*,clock=time.monotonic,defer_final_review=False):
    """Fresh, empty journal only. All steps use the existing JS transition
    evaluator. Callbacks are mandatory; no autonomous retry, recovery or
    resume. On failure retain the journal for separate authorized recovery."""
    require(type(defer_final_review) is bool,"invalid_final_review_mode")
    p=clone(native.plan)
    require(journal.read()==[],"previous_attempt_no_replay")
    require(recovery_ready(clone(p)) is True,"recovery_not_ready")
    entries=[]
    # Reuse the immediately preceding complete readback only within this
    # invocation and a bounded age measured from the START of observation.
    # The current role still receives a fresh native read before every write.
    # If the budget is exhausted after intent, stop; never replay.
    reuse_limit=60
    mutation_limit=120
    def observe():
        start=clock()
        result=native.observe()
        require(0<=clock()-start<mutation_limit,"observation_budget_exhausted")
        return result,start
    def permit():
        require(journal.read()==entries and authorize(clone(p),clone(entries)) is True,"clearance_or_journal_changed")
        fresh=gate()
        # Validate even with a pending intent; review verifies the live gate.
        evaluate("review",plan=p,gate=fresh,entries=entries,all={})
        require(0<=clock()-before_started<mutation_limit,"prewrite_observation_expired")
        return True
    # review with an empty observation is only valid for a pending intent.
    def verified_gate(all_):
        require(journal.read()==entries and authorize(clone(p),clone(entries)) is True,"clearance_or_journal_changed")
        g=gate()
        evaluate("review",plan=p,gate=g,entries=entries,all=all_)
        return g
    def append(next_):
        require(journal.append(clone(entries),clone(next_[-1])) is True,"intent_not_durable")
        require(journal.read()==next_,"journal_readback")
        entries[:]=next_
    # A slow first scan used to be discarded and immediately repeated.
    # Take the first complete observation directly at the first intent,
    # applying the unchanged hard age limit at the mutation permit.
    before,before_started=None,None
    for _ in p["steps"]:
        if before is None or not 0<=clock()-before_started<reuse_limit:
            before,before_started=observe()
        g=verified_gate(before)
        next_=evaluate("intent",plan=p,gate=g,entries=entries,all=before)
        append(next_)
        entry=entries[-1]
        if entry["operation"]!="VERIFY_STAGED_ROLE":
            native.mutate(entry,before,permit)
            # Every actual write still gets an independent full readback.
            after,after_started=observe()
        elif 0<=clock()-before_started<reuse_limit:
            # VERIFY is a journal-only step immediately following an exact
            # post-restore readback. The evaluator checks the same immutable
            # candidate, original HEAD and all four roles. No Google Script
            # mutation occurs; refresh if the evidence has aged.
            after,after_started=before,before_started
        else:
            after,after_started=observe()
        g=verified_gate(after)
        append(evaluate("confirm",plan=p,gate=g,entries=entries,all=after))
        before,before_started=after,after_started
    if defer_final_review:
        # The maintenance binding performs an independent complete review
        # immediately after this return and again before resume. This is
        # only a checkpoint-complete state, never final verification.
        require(len(entries)==2*len(p["steps"]),"stage_checkpoints_incomplete")
        return {"state":"STAGE_CHECKPOINTS_COMPLETE","executable":False,"releaseAllowed":False,"writerAllowed":False}
    final,_=observe()
    g=verified_gate(final)
    result=evaluate("review",plan=p,gate=g,entries=entries,all=final)
    require(result["state"]=="STAGED_VERIFIED","stage_not_verified")
    return result
