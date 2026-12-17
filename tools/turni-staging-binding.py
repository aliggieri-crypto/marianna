"""Bind the disabled staging runner to the existing private TEST journal
and signed maintenance controller. No CLI, credentials, or live invocation.
Provisioning an owner-approved tab and independently verified gate evidence
remains outside this module; never manufacture those inputs.
"""
import copy
import json
from pathlib import Path
import re
import runpy
import time

ROOT=Path(__file__).resolve().parents[1]
N=runpy.run_path(str(ROOT/"tools/turni-staging-native.py"))
M=runpy.run_path(str(ROOT/"tools/notification-maintenance.py"))
r=N["r"];require=N["require"];clone=copy.deepcopy
TITLE="Marianna - registro tecnico rilascio TEST"
HEADER="MARIANNA DISABLED STAGING V1"
PHASES=("pause_attempt","paused_verified","stage_attempt","stage_verified","resume_attempt","resumed_verified")
PHASE_MAP={"publication_attempt":"stage_attempt","publication_verified":"stage_verified"}

def binding(plan,issued,expires):
    require(type(issued) is int and type(expires) is int and 0<expires-issued<=1800000 and expires==plan["expires"],"invalid_clearance_expiry")
    return {"environment":"TEST","operation":"TURNI_DISABLED_STAGE","commit":plan["commit"],"request":plan["request"],
            "fingerprint":plan["fingerprint"],"issued":issued,"expires":expires,"scope":"pause-stage-restore-resume-no-publication"}

def approval_check(plan,approval,now):
    require(type(approval) is dict and approval==binding(plan,approval.get("issued"),approval.get("expires")) and approval["issued"]<=now<approval["expires"],"invalid_or_expired_clearance")

def encode(x):
    return json.dumps(x,ensure_ascii=False,separators=(",",":"))

def walk(tabs):
    for t in tabs:
        yield t
        yield from walk(t.get("childTabs",[]))

class Journal:
    """One new, specifically authorized child tab in the existing private
    technical register. Existing HTTP single-attempt transport injected.
    Initial revision is independently pinned after owner clearance; no new
    execution from a changed revision, including a truncated journal.
    This is controlled recovery, not an independently privileged anchor.
    """
    def __init__(self,doc,tab,title,token,http,plan,approval,initial_revision,*,clock=lambda:int(time.time()*1000),owner_prefix=()):
        require(re.fullmatch(r"[A-Za-z0-9_-]+",doc) and re.fullmatch(r"[A-Za-z0-9_.-]+",tab) and title.startswith("Staging turni TEST ") and bool(initial_revision),"journal_binding")
        self.base="https://docs.googleapis.com/v1/documents/"+doc
        self.doc,self.tab,self.title,self.token,self.http=doc,tab,title,token,http
        self.plan,self.approved=clone(plan),clone(approval)
        self.initial_revision,self.clock=initial_revision,clock
        self.previous=[];self.failed=False
        require(not owner_prefix or (plan.get("stageRole")=="admin" and len(owner_prefix)==2 and owner_prefix[0].startswith("OWNER_REVIEW ") and owner_prefix[1].startswith("EXECUTION ")),"invalid_owner_prefix")
        self.owner_prefix=tuple(owner_prefix)
        approval_check(self.plan,self.approved,self.clock())
        N["evaluate"]("chain",plan=self.plan,entries=[])
    def _read(self):
        d=self.http("GET",self.base+"?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS",self.token,None)
        require(d.get("documentId")==self.doc and d.get("title")==TITLE and isinstance(d.get("revisionId"),str) and d["revisionId"],"journal_identity")
        tabs=[t for t in walk(d.get("tabs",[])) if t.get("tabProperties",{}).get("tabId")==self.tab or t.get("tabProperties",{}).get("title")==self.title]
        require(len(tabs)==1 and tabs[0]["tabProperties"]["tabId"]==self.tab and tabs[0]["tabProperties"]["title"]==self.title,"journal_tab")
        content=tabs[0]["documentTab"]["body"]["content"]
        chunks=[]
        for paragraph in content:
            if "sectionBreak" in paragraph and not chunks:continue
            require("paragraph" in paragraph,"journal_not_plain_text")
            for el in paragraph["paragraph"]["elements"]:
                require(isinstance(el.get("textRun",{}).get("content"),str),"journal_not_plain_text")
                chunks.append(el["textRun"]["content"])
        lines=[l for l in "".join(chunks).splitlines() if l.strip()]
        require(tuple(lines[:len(self.owner_prefix)])==self.owner_prefix,"owner_evidence_changed")
        lines=lines[len(self.owner_prefix):]
        require(len(lines)>=2 and lines[0]==HEADER and lines[1].startswith("CLEARANCE "),"journal_header")
        approval=json.loads(lines[1][10:])
        require(approval==self.approved,"clearance_changed")
        events=[];entries=[];phases=[]
        prev=r["hashtext"](r["canonical"](approval))
        for line in lines[2:]:
            require(line.startswith("EVENT "),"journal_event")
            event=json.loads(line[6:]);body={k:v for k,v in event.items() if k!="digest"}
            require(set(event)=={"sequence","previous","kind","value","digest"} and event["sequence"]==len(events)+1 and event["previous"]==prev and event["digest"]==r["hashtext"](r["canonical"](body)),"journal_chain")
            if event["kind"]=="phase":
                require(len(phases)<len(PHASES) and event["value"]==PHASES[len(phases)],"journal_phase")
                if event["value"]=="stage_verified":require(len(entries)==2*len(self.plan["steps"]),"journal_stage_incomplete")
                phases.append(event["value"])
            else:
                require(event["kind"]=="checkpoint" and phases==list(PHASES[:3]),"journal_checkpoint_phase")
                entries.append(event["value"])
            events.append(event);prev=event["digest"]
        N["evaluate"]("chain",plan=self.plan,entries=entries)
        require(len(events)>=len(self.previous) and events[:len(self.previous)]==self.previous,"journal_truncated")
        self.previous=clone(events)
        return events,entries,phases,d["revisionId"],prev
    def read(self):return self._read()[1]
    def fresh(self):
        events,_,_,revision,_=self._read()
        return not events and revision==self.initial_revision
    def authorized(self):
        approval_check(self.plan,self.approved,self.clock())
        return not self.failed
    def _append(self,kind,value,expected):
        require(self.authorized(),"journal_requires_reconciliation")
        try:
            events,entries,phases,rev,prev=self._read()
            require(entries==expected,"journal_changed")
            if kind=="phase":
                require(len(phases)<len(PHASES) and value==PHASES[len(phases)],"phase_order")
                if not phases:require(not events and rev==self.initial_revision,"initial_revision_changed")
                if value=="stage_verified":require(len(entries)==2*len(self.plan["steps"]),"stage_incomplete")
            else:
                require(kind=="checkpoint" and phases==list(PHASES[:3]),"stage_not_authorized")
                N["evaluate"]("chain",plan=self.plan,entries=entries+[value])
            event={"sequence":len(events)+1,"previous":prev,"kind":kind,"value":clone(value)}
            event["digest"]=r["hashtext"](r["canonical"](event))
            self.http("POST",self.base+":batchUpdate",self.token,{"writeControl":{"requiredRevisionId":rev},"requests":[{"insertText":{"endOfSegmentLocation":{"tabId":self.tab},"text":"\nEVENT "+encode(event)+"\n"}}]})
            require(self._read()[0]==events+[event],"journal_readback")
            return True
        except Exception:
            self.failed=True;raise
    def append(self,expected,entry):return self._append("checkpoint",entry,expected)
    def phase(self,name):
        return self._append("phase",PHASE_MAP.get(name,name),self.read())

def execute_bound(native,journal,controller,evidence,recovery_ready,*,clock=lambda:int(time.time()*1000),sleep=time.sleep):
    """Reuse the existing maintenance orchestration. The owner-approved plan
    must have been reviewed before pause. evidence() is an independent,
    authenticated provider of current archive and flags; recovery_ready()
    must verify the actual authorized recovery path, not a boolean fixture.
    No publication path exists; the maintenance helper's historical phase
    names are mapped to staging in the private tab.
    """
    p=clone(native.plan)
    require(journal.plan==p and journal.fresh() and journal.authorized(),"staging_not_fresh")
    def current_evidence():
        e=evidence()
        require(type(e) is dict and set(e)=={"archive","configuration"} and e["archive"].get("environment")=="TEST" and e["archive"].get("width")==22 and e["archive"].get("headerVerified") is True and e["archive"].get("backupVerified") is True and e["archive"].get("fingerprint")==p["archive"] and e["archive"].get("legacyDigest")==p["legacyDigest"],"archive_evidence_drift")
        flags={"TURNI_ENABLED_TEST","TURNI_PERFORMANCE_ENABLED_TEST","TURNI_EXTENDED_WRITE_TEST","TURNI_SYNC_ENABLED_TEST","TURNI_BELL_ENABLED_TEST","TURNI_BELL_CLIENT_TEST","TURNI_JOURNAL_EMAIL_TEST","TURNI_STAFF_JOURNAL_EMAIL_TEST","TURNI_NOTICE_EMAIL_TEST","TURNI_NOTICE_STAFF_EMAIL_TEST","TURNI_NOTICE_ANOMALIES_TEST"}
        require(set(e["configuration"])==set(N["ROLES"]) and all(set(x)==flags and all(v is None or v=="false" for v in x.values()) for x in e["configuration"].values()),"configuration_evidence_drift")
        return e
    def authorize(plan,entries):
        # execute() independently reads and verifies the journal immediately
        # before this callback, including on the pending-intent write path.
        # Avoid a duplicate GET in the same synchronous check.
        return plan==p and journal.authorized()
    def gate():
        e=current_evidence()
        return {"environment":"TEST","request":p["request"],"fingerprint":p["fingerprint"],"archive":e["archive"]["fingerprint"],"legacyDigest":e["archive"]["legacyDigest"],"configuration":e["configuration"],"guard":controller.status(),"now":clock()}
    def baseline():
        require(recovery_ready(clone(p)) is True,"recovery_not_ready")
        current_evidence()
        observed=native.observe()
        for role,o in observed.items():
            a=p["snapshots"][role]
            require(o["head"]==a["head"] and o["latest"]==a["latestVersion"] and not o["matches"],"baseline_drift")
        return journal.fresh() and journal.authorized()
    def stage(window_gate):
        require(window_gate() is True,"maintenance_not_ready")
        # guarded_release invokes verify_release immediately after stage.
        # Avoid a redundant complete scan inside the checkpoint executor.
        return N["execute"](native,journal,gate,authorize,recovery_ready,defer_final_review=True)["state"]=="STAGE_CHECKPOINTS_COMPLETE"
    def verify():
        observed=native.observe()
        # Check the gate and journal after the potentially slow native scan.
        result=N["evaluate"]("review",plan=p,gate=gate(),entries=journal.read(),all=observed)
        return journal.authorized() and result["state"]=="STAGED_VERIFIED"
    def checkpoint(phase):
        # Recovery must be available before PAUSE; no blind retry/resume.
        if phase=="pause_attempt":
            require(recovery_ready(clone(p)) is True,"recovery_not_ready")
        if phase=="resume_attempt":
            require(verify() is True,"stage_final_drift")
        return journal.phase(phase)
    return M["guarded_release"](controller,p["request"],p["expires"],verify_baseline=baseline,publish=stage,verify_release=verify,checkpoint=checkpoint,clock=clock,sleep=sleep)
