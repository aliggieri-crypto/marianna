"""DEV-only binding for the incremental PROD release. No live CLI.
Explicit injected single-attempt HTTP, private Docs transport and signed
controller. Never use the bootstrap/old publication clearance for a new release.
"""
import copy
import importlib.util
import json
from pathlib import Path
import re
import sys
import time
import urllib.parse

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    mod=importlib.util.module_from_spec(spec);sys.modules[name]=mod;spec.loader.exec_module(mod);return mod

a=load("prod_bound_adapter","promotion-google-adapter.py")
c=load("prod_bound_core","incremental-release-core.py")
i=load("prod_bound_integration","prod-release-maintenance-integration.py")
q=load("prod_bound_prior","prod-maintenance-reconcile-attempt.py")
p=load("prod_bound_publish","promotion-publish-transport.py")
budget_module=load("prod_bound_budget","prod-release-budget.py")
j=q.j
require=i.require
ROLES=i.ROLES
APPROVAL="MARIANNA_PROD_INCREMENTAL_CLEARANCE_V1 "
PREFIX="MARIANNA_PROD_INCREMENTAL_CHECKPOINT_V1 "
REHEARSAL="MARIANNA_PROD_NOTIF_REHEARSAL_V1 "
REHEARSAL_CP="MARIANNA_PROD_NOTIF_REHEARSAL_CHECKPOINT_V1 "
EVIDENCE={"backup","config","tests","publication","parity","new_writes_disabled"}
PRIOR=q.INSTALL_DIGEST

def metadata_digest(md):
    return j.sha(json.dumps(md,sort_keys=True,separators=(",",":")))

class BoundTransport:
    def __init__(self,ids,tokens,initial,updated,approved,rows,gate,claim,*,http):
        require(set(ids)==set(initial)==set(updated)==set(rows)==ROLES,"wrong_role_set")
        require(bool(approved) and set(approved)<ROLES and "central" not in approved,"invalid_scope")
        require(callable(http) and callable(claim) and callable(gate),"missing_transport_gate")
        self.ids=dict(ids);self.tokens=tuple(tokens);self.rows=rows
        self.updated=copy.deepcopy(updated);self.initial=copy.deepcopy(initial)
        self.approved=set(approved);self.gate=gate;self.claim=claim;self.http=http
        self.attempted=set();self.failed=False
        for role,s in initial.items():
            require(a.inventory.hashtext(ids[role])==s.project_fingerprint,"wrong_project_pin")
            require(s.deployment_fingerprint==a.inventory.SPECS["PROD"][role][2],"wrong_prod_deployment")
        self.stage=p.stage.StageTransport(self.ids,*tokens,write_gate=self.permit,request=self.send)
    def permit(self,role,action):
        return (not self.failed and role in self.approved and (role,action) not in self.attempted and self.gate(role,action) is True)
    def send(self,method,url,token,body):
        # Called exclusively through the narrow Stage/Publish transports.
        require(not self.failed,"uncertain_transport")
        try:
            if method!="GET":
                parts=urllib.parse.urlsplit(url).path.split("/")
                role=next(r for r,s in self.ids.items() if s==parts[3])
                action={"content":"editor","versions":"version","deployments":"pointer"}[parts[4]]
                require(role in self.approved and (role,action) not in self.attempted,"duplicate_or_unapproved_mutation")
                require(self.claim(role,action) is True,"mutation_claim_unconfirmed")
                self.attempted.add((role,action))
            return self.http(method,url,token,body)
        except Exception:
            self.failed=True
            raise
    def __call__(self,kind,method,url,body):
        require(not self.failed,"uncertain_transport")
        if method=="GET":return self.stage(kind,method,url,body)
        parsed=urllib.parse.urlsplit(url)
        require(parsed.scheme=="https" and parsed.netloc==p.stage.HOST and not parsed.query and not parsed.fragment,"destination_forbidden")
        match=re.fullmatch(r"/v1/projects/([A-Za-z0-9_-]+)/(content|versions|deployments/[A-Za-z0-9_-]+)",parsed.path)
        require(match is not None and match[1] in self.ids.values(),"destination_forbidden")
        role=next(r for r,s in self.ids.items() if s==match[1])
        require(role in self.approved,"role_not_approved")
        if kind=="project":
            if match[2]=="content":
                require(method=="PUT" and type(body) is dict and set(body)=={"files"},"invalid_content_body")
                files=a.inventory.source_map({"scriptId":match[1],"files":body["files"]},match[1])
                require(files==self.updated[role],"candidate_content_mismatch")
            else:
                require(method=="POST" and match[2]=="versions" and body=={"description":"Marianna coordinated reviewed candidate"},"version_not_approved")
            return self.stage(kind,method,url,body)
        require(kind=="deployment" and method=="PUT" and match[2].startswith("deployments/"),"destination_forbidden")
        version=self.rows[role]["release"]
        require(type(version) is int and version>self.initial[role].version,"candidate_version_unverified")
        cfg=copy.deepcopy(self.initial[role].deployment_metadata["config"]);cfg["versionNumber"]=version
        require(body=={"deploymentConfig":cfg},"deployment_config_changed")
        targets={r:{"deployment":s.deployment_fingerprint,"version":self.rows[r]["release"] or s.version} for r,s in self.initial.items()}
        return p.PublishTransport(self.ids,self.tokens,targets,operation="PUBLISH",write_gate=self.permit,request=self.send)(kind,method,url,body)

def factory(*,ids,tokens,initial,updated,approved,rows,authorize,http,sleep,fresh):
    def make(checkpoint,transport_gate,claim):
        def final_claim(role,action):
            # One fresh private document read after all payload/target checks,
            # then a fresh signed gate inside claim; never cache remote state.
            require(fresh() is True,"clearance_not_current")
            return claim(role,action)
        transport=BoundTransport(ids,tokens,initial,updated,approved,rows,transport_gate,final_claim,http=http)
        def publication(gates,staged):
            return (authorize() is True and set(staged)==ROLES and
                    all(staged[r]["phase"] in ("staged","published_verified","backup_verified") and
                        all(staged[r][k]==rows[r][k] for k in ("project","deployment","metadata","backup","release")) for r in ROLES))
        return c.optimized_adapter(a.GoogleAdapter)("PROD",ids,transport,gate_check=lambda _:authorize() is True,
                    recovery_check=lambda _:False,journal_store=checkpoint,publication_check=publication,
                    write_enabled=True,sleep=sleep)
    return make

def verify_prior(text,doc_id,transport):
    q.verify_history(text,doc_id,transport)
    rows=q.m.entries(text)
    prior=copy.deepcopy(rows[-1]["journal"])
    # The original pointer_attempt remains immutable; the independent read-only
    # run and rehearsal attest v8. The next baseline must match fresh observations.
    prior["central"]["phase"]="published_verified"
    require(all(v["phase"]=="published_verified" and v["release"]==i.VERSIONS[k] for k,v in prior.items()),"prior_version_mismatch")
    lines=text.splitlines()
    require(not any(x.startswith(("MARIANNA_PROD_MAINTENANCE_CLEARANCE_V1 ","MARIANNA_PROD_MAINTENANCE_LAUNCH_V1 ",REHEARSAL,PREFIX)) for x in lines),"previous_attempt_or_active_clearance")
    archived=[json.loads(x[len("ARCHIVED_CONSUMED_"+REHEARSAL):]) for x in lines if x.startswith("ARCHIVED_CONSUMED_"+REHEARSAL)]
    cps=[json.loads(x[len(REHEARSAL_CP):]) for x in lines if x.startswith(REHEARSAL_CP)]
    require(len(archived)==1 and len(cps)==4 and
            [x["phase"] for x in cps]==["pause_attempt","paused_verified","resume_attempt","resumed_verified"] and
            all(x["request"]==archived[0]["request"] and x["run"]=="49334367189-1" and x["version"]==8 for x in cps),
            "rehearsal_not_closed")
    return prior

class ReleaseRecord:
    """One exact approval in the existing private journal; immutable history,
    CAS append and full readback. No reusing previous requests.
    """
    def __init__(self,store,*,clock):
        self.store,self.clock=store,clock
        self.failed=False;self.latest=None;self.binding=None
        _,_,text=store.observe()
        self.prior=verify_prior(text,store.doc_id,store.request)
        approvals=[json.loads(x[len(APPROVAL):]) for x in text.splitlines() if x.startswith(APPROVAL)]
        require(len(approvals)==1,"missing_or_ambiguous_clearance")
        self.approval=approvals[0]
        require(type(self.approval) is dict and set(self.approval)=={"operation","binding","issued","prior_digest","evidence"} and
                self.approval["operation"]=="PROD_INCREMENTAL_PUBLISH" and self.approval["prior_digest"]==PRIOR,"invalid_clearance")
        require(type(self.approval["issued"]) is int,"invalid_issued")
        ev=self.approval["evidence"]
        require(type(ev) is dict and set(ev)==EVIDENCE,"missing_evidence")
        for value in ev.values():
            require(type(value) is dict and set(value)=={"verified","reference"} and value["verified"] is True and
                    type(value["reference"]) is str and re.fullmatch(r"[A-Za-z0-9_-]{8,128}",value["reference"]),"evidence_not_verified")
        self.expected=text
        require(text.endswith("\n"),"invalid_terminal_newline")
    def current(self):
        require(not self.failed,"journal_requires_reconciliation")
        try:
            rev,end,text=self.store.observe()
            require(text==self.expected,"private_record_changed")
            return rev,end
        except Exception:
            self.failed=True
            raise
    def authorize(self,binding=None,*,fresh=False):
        require(not self.failed,"journal_requires_reconciliation")
        if binding is not None:
            require(binding==self.approval["binding"],"clearance_scope_mismatch")
            require(all(all(binding["baseline"][role][k]==self.prior[role][rk] for k,rk in
                            (("version","release"),("project","project"),("deployment","deployment"),("metadata","metadata"))) for role in ROLES),
                    "prior_identity_mismatch")
            self.binding=copy.deepcopy(binding)
        require(self.binding is not None,"missing_binding")
        issued=self.approval["issued"];expires=self.binding["expires"]
        require(issued<=self.clock()<expires and 0<expires-issued<=30*60*1000,"clearance_expired")
        # Local structural/expiry checks are cheap. Freshness is enforced
        # on every CAS append and immediately before each external mutation.
        if fresh:self.current()
        return True
    def read(self):
        require(not self.failed,"journal_requires_reconciliation")
        return copy.deepcopy(self.latest)
    def append(self,entry):
        try:
            require(self.binding is not None and entry["binding"]==self.binding,"checkpoint_scope_mismatch")
            require(set(entry)=={"binding","sequence","phase","previous","journal","digest"},"invalid_checkpoint")
            require(entry["sequence"]==(self.latest["sequence"]+1 if self.latest else 1) and
                    entry["previous"]==(self.latest["digest"] if self.latest else "0"*64) and
                    entry["digest"]==i.digest({k:v for k,v in entry.items() if k!="digest"}),"checkpoint_chain_mismatch")
            phases=("pause_attempt","paused_verified","publication_attempt","release_checkpoint","publication_verified","resume_attempt","resumed_verified")
            phase=entry["phase"]
            require(phase in phases and (phase=="pause_attempt" if self.latest is None else
                     (phase==self.latest["phase"]=="release_checkpoint" or phases.index(phase)==phases.index(self.latest["phase"])+1)),
                    "invalid_transition")
            j.validate(entry["journal"])
            self.authorize()
            rev,end=self.current()
            marker=PREFIX+j.canonical(entry)
            # Index is taken from the raw Docs body, not the extracted text view.
            insert="\n"+marker+"\n"
            self.store.request("POST",{"writeControl":{"requiredRevisionId":rev},"requests":[{"insertText":{"location":{"index":end},"text":insert}}]})
            self.expected=self.expected[:-1]+insert+self.expected[-1:]
            self.current()
            self.latest=copy.deepcopy(entry)
            return True
        except Exception:
            self.failed=True
            raise

def run(*,ids,tokens,initial,updated,approved,order,rows,gates,request,expires,candidate,
        controller,store,http,verify_live,clock=lambda:int(time.time()*1000),sleep=time.sleep,budget=None):
    # The protected caller supplies exact reviewed inputs and one-attempt HTTP.
    # A shared budget includes the preflight when supplied by that caller.
    require(type(approved) is dict and 1<=len(approved)<=3 and "central" not in approved,"invalid_scope")
    budget=budget if budget is not None else budget_module.Budget(len(approved),sleep=sleep)
    require(not budget.failed and not budget.readonly and
            not any(budget.count[k] for k in ("script_write","docs_write","signed_write")),"fresh_writer_required")
    raw_docs=store.request
    store.request=budget.docs(raw_docs)
    try:
        record=ReleaseRecord(store,clock=clock)
        require(rows==record.prior,"prior_rows_mismatch")
        result=i.integrate(core=c,controller=budget.controller(controller),request=request,expires=expires,candidate=candidate,
            adapter_factory=factory(ids=ids,tokens=tokens,initial=initial,updated=updated,approved=approved,rows=rows,
                                    authorize=record.authorize,http=budget.script(http),sleep=sleep,
                                    fresh=lambda:record.authorize(fresh=True)),
            initial=initial,updated=updated,approved=approved,order=order,rows=rows,gates=gates,metadata_digest=metadata_digest,
            verify_authorization=record.authorize,store=record.append,read_store=record.read,verify_live=verify_live,
            verify_fresh=lambda:record.authorize(fresh=True),clock=clock,sleep=sleep)
        require(budget.count["script_write"]==3*len(approved) and budget.count["signed_write"]==2
                and budget.count["docs_write"]==6+5*len(approved),"unexpected_mutation_count")
        result["api_counts"]=dict(budget.count)
        return result
    except Exception:
        budget.failed=True
        raise
    finally:
        store.request=raw_docs
