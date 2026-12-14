"""Private TEST release clearance and exact candidate binding.

No live entrypoint or credential provisioning. The independently authorized
caller must supply a private approval reader, verified commit materializer,
current evidence verifier and already authorized service credentials.
Never derive clearance from a successful CI run or a public request file.
"""
import copy
import re
import time
import importlib.util
from pathlib import Path
import sys

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m

b=load("clearance_bound","test-release-bound-transport.py")
i=load("clearance_integration","test-release-maintenance-integration.py")
m=load("clearance_maintenance","notification-maintenance.py")
require=b.require
ROLES=b.ROLES
ORDER=tuple(b.a.ROLES)
EVIDENCE={"backup","configuration","schema","oauth","guard","head_reconciliation","candidate_tests","journal_access"}
GUARD_UNITS={("Codice","SERVER_JS"),("NotifichePonteTest","SERVER_JS"),
             ("ManutenzioneNotificheTest","SERVER_JS"),("ControlloManutenzioneTest","SERVER_JS")}
FIELDS={"operation","environment","candidate","request","issued","expires","run","attempt","journal",
        "approval","roles","order","evidence"}

def hexstr(x,n):return type(x) is str and re.fullmatch("[a-f0-9]{"+str(n)+"}",x) is not None
def ref(x):return type(x) is str and re.fullmatch(r"[A-Za-z0-9_-]{8,128}",x) is not None

def describe(initial,updated,approved):
    require(set(initial)==set(updated)==ROLES and bool(approved) and set(approved)<=ROLES,"invalid_scope")
    roles={}
    for role in ORDER:
        s=initial[role]
        require(s.editor==s.published,"unreconciled_editor")
        require(s.deployment_fingerprint==b.a.inventory.SPECS["TEST"][role][2],"wrong_test_deployment")
        delta=b.c.changed_units(s.published,updated[role])
        require(delta==set(approved.get(role,())) and bool(delta)==(role in approved),"unapproved_scope")
        # A release controlled by this guard must not replace the guard or its
        # routing/trigger code. Such changes need a separately reviewed path.
        require(role!="central" or not(delta&GUARD_UNITS),"maintenance_guard_change_forbidden")
        roles[role]={"project":s.project_fingerprint,"deployment":s.deployment_fingerprint,
            "metadata":b.j.digest(s.deployment_metadata),"version":s.version,
            "baseline":b.a.inventory.digest(s.published),"candidate":b.a.inventory.digest(updated[role]),
            "units":[list(k) for k in sorted(delta)]}
    return roles

class Clearance:
    def __init__(self,reader,*,candidate,request,run,attempt,document_id,roles,verify_evidence,clock):
        require(hexstr(candidate,40) and hexstr(request,32),"invalid_binding")
        require(type(run) is str and re.fullmatch(r"[1-9][0-9]*",run) and attempt=="1","wrong_run_or_attempt")
        require(type(document_id) is str and re.fullmatch(r"[A-Za-z0-9_-]+",document_id),"invalid_document")
        self.reader,self.verify_evidence,self.clock=reader,verify_evidence,clock
        self.binding={"operation":"TEST_INCREMENTAL_RELEASE","environment":"TEST","candidate":candidate,
            "request":request,"run":run,"attempt":attempt,"journal":b.a.inventory.hashtext(document_id),
            "roles":copy.deepcopy(roles),"order":list(ORDER)}
        self.record=None
    def read(self):
        r=self.reader()
        require(type(r) is dict and set(r)==FIELDS,"missing_or_ambiguous_clearance")
        require(all(r[k]==v for k,v in self.binding.items()),"clearance_scope_mismatch")
        now=self.clock()
        require(type(r["issued"]) is int and type(r["expires"]) is int and r["issued"]<=now<r["expires"]
                and 0<r["expires"]-r["issued"]<=1800000,"clearance_expired")
        require(ref(r["approval"]),"invalid_approval_reference")
        require(type(r["evidence"]) is dict and set(r["evidence"])==EVIDENCE,"missing_evidence")
        require(all(ref(v) for v in r["evidence"].values()),"invalid_evidence_reference")
        require(self.verify_evidence(copy.deepcopy(r["evidence"]),copy.deepcopy(self.binding)) is True,"evidence_unverified")
        return copy.deepcopy(r)
    def begin(self):
        require(self.record is None,"clearance_already_started")
        self.record=self.read()
        return copy.deepcopy(self.record)
    def check(self):
        try:return self.record is not None and self.read()==self.record
        except Exception:return False

def run(*,candidate,request,run_id,attempt,document_id,ids,tokens,docs_token,
        read_approval,materialize,verify_evidence,verify_guard,verify_live,
        controller,clock=lambda:int(time.time()*1000),sleep=time.sleep,http=b.p.stage.http):
    """Callable composition only. materialize must independently verify exact
    reviewed Git commit, native baseline and patch mapping, never just accept
    a caller-supplied digest. Approval reader must be private and independent.
    verify_guard must check the actual installed guard, not a local fixture.
    All callbacks remain mandatory; no production path, no auto-recovery.
    """
    require(hexstr(candidate,40),"invalid_candidate")
    require(attempt=="1","wrong_run_or_attempt")
    # Read-only observation through the same narrow transport. No authorization
    # or mutation is derived from these observations alone.
    stage=b.p.stage.StageTransport(ids,*tokens,write_gate=lambda *_:False,request=http)
    reader=b.a.GoogleAdapter("TEST",ids,stage,sleep=sleep)
    initial={r:reader.observe(r) for r in ORDER}
    require(all(s.editor==s.published for s in initial.values()),"unreconciled_editor")
    require(verify_guard(copy.deepcopy(initial)) is True,"guard_unverified")
    updated,approved=materialize(candidate,copy.deepcopy(initial))
    updated,approved=copy.deepcopy(updated),copy.deepcopy(approved)
    roles=describe(initial,updated,approved)
    rows={r:{"backup":None,"release":s.version,"phase":"published_verified","project":s.project_fingerprint,
             "deployment":s.deployment_fingerprint,"metadata":b.j.digest(s.deployment_metadata)} for r,s in initial.items()}
    b.c.validate_scope(initial,updated,approved,ORDER,rows,metadata_digest=b.j.digest)
    clearance=Clearance(read_approval,candidate=candidate,request=request,run=run_id,attempt=attempt,
        document_id=document_id,roles=roles,verify_evidence=verify_evidence,clock=clock)
    record=clearance.begin()
    docs=b.DocsTransport(document_id,docs_token,authorize=clearance.check,http=http)
    journal=b.j.TestJournal(document_id,request,candidate,docs)
    return i.integrate(core=b.c,maintenance=m,controller=controller,request=request,expires=record["expires"],
        adapter_factory=b.factory(ids=ids,tokens=tokens,initial=initial,updated=updated,approved=approved,
            rows=rows,verify_authorization=clearance.check,sleep=sleep,http=http),
        initial=initial,updated=updated,approved=approved,order=ORDER,rows=rows,gates=record,
        metadata_digest=b.j.digest,verify_authorization=clearance.check,
        verify_guard_compatibility=lambda:verify_guard(copy.deepcopy(initial)) is True,
        store=journal.append,read_store=journal.read,verify_live=lambda:verify_live(candidate,copy.deepcopy(rows)) is True,
        clock=clock,sleep=sleep)
