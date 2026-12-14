"""TEST-only release transport and adapter factory. No live entrypoint.

An independently authorized caller must supply exact baseline/candidate,
current clearance, maintenance controller, private document and credentials.
No change to the original PROD adapter or bootstrap path.
"""
import copy
import importlib.util
from pathlib import Path
import re
import sys
import urllib.parse

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    mod=importlib.util.module_from_spec(spec);sys.modules[name]=mod;spec.loader.exec_module(mod);return mod

a=load("test_bound_google","promotion-google-adapter.py")
c=load("test_bound_core","incremental-release-core.py")
p=load("test_bound_publish","promotion-publish-transport.py")
j=load("test_bound_journal","test-release-journal.py")
require=a.require
ROLES=set(a.ROLES)

class TestTransport:
    def __init__(self,ids,tokens,initial,updated,approved,rows,gate,*,http=p.stage.http):
        require(set(ids)==set(initial)==set(updated)==set(rows)==ROLES,"wrong_role_set")
        require(set(approved)<=ROLES and bool(approved),"invalid_scope")
        self.ids=dict(ids);self.tokens=tuple(tokens);self.rows=rows
        self.updated=copy.deepcopy(updated);self.initial=copy.deepcopy(initial)
        self.approved=set(approved);self.gate=gate;self.http=http;self.attempted=set();self.failed=False
        for role,s in initial.items():
            require(a.inventory.hashtext(ids[role])==s.project_fingerprint,"wrong_project_pin")
            require(s.deployment_fingerprint==a.inventory.SPECS["TEST"][role][2],"wrong_test_deployment")
        self.stage=p.stage.StageTransport(self.ids,*tokens,write_gate=self.permit,request=self.send)
    def permit(self,role,action):
        return (not self.failed and role in self.approved and (role,action) not in self.attempted
                and self.gate(role,action) is True)
    def send(self,method,url,token,body):
        if method=="GET":return self.http(method,url,token,body)
        parts=urllib.parse.urlsplit(url).path.split("/")
        role=next(r for r,s in self.ids.items() if s==parts[3])
        action="pointer" if parts[4]=="deployments" else "version" if parts[4]=="versions" else "editor"
        require(self.permit(role,action),"test_transport_not_authorized")
        self.attempted.add((role,action))
        try:return self.http(method,url,token,body)
        except Exception:
            self.failed=True
            raise
    def __call__(self,kind,method,url,body):
        if method=="GET":return self.stage(kind,method,url,body)
        require(not self.failed,"uncertain_test_mutation")
        parsed=urllib.parse.urlsplit(url)
        m=re.fullmatch(r"/v1/projects/([A-Za-z0-9_-]+)/(content|versions|deployments/[A-Za-z0-9_-]+)",parsed.path)
        require(m is not None and m[1] in self.ids.values(),"test_destination_forbidden")
        role=next(r for r,s in self.ids.items() if s==m[1])
        require(role in self.approved,"test_role_not_approved")
        if kind=="project":
            if m[2]=="content":
                require(type(body) is dict and set(body)=={"files"},"invalid_content_body")
                files=a.inventory.source_map({"scriptId":m[1],"files":body["files"]},m[1])
                require(files==self.updated[role],"candidate_content_mismatch")
            else:
                require(m[2]=="versions" and body=={"description":"Marianna coordinated reviewed candidate"},"test_version_not_approved")
            return self.stage(kind,method,url,body)
        require(kind=="deployment" and m[2].startswith("deployments/"),"test_destination_forbidden")
        row=self.rows[role];version=row["release"]
        require(type(version) is int and version>self.initial[role].version,"candidate_version_unverified")
        cfg=copy.deepcopy(self.initial[role].deployment_metadata["config"]);cfg["versionNumber"]=version
        require(body=={"deploymentConfig":cfg},"deployment_config_changed")
        targets={r:{"deployment":s.deployment_fingerprint,"version":self.rows[r]["release"] or s.version} for r,s in self.initial.items()}
        return p.PublishTransport(self.ids,self.tokens,targets,operation="PUBLISH",write_gate=self.permit,request=self.send)(kind,method,url,body)

class TestAdapter(a.GoogleAdapter):
    def __init__(self,ids,transport,*,gate_check,journal_store,publication_check,sleep):
        require(isinstance(transport,TestTransport),"test_transport_required")
        # Keep the original constructor's TEST read-only default; opt into
        # this separate, constrained subclass only.
        super().__init__("TEST",ids,transport,write_enabled=False,gate_check=gate_check,
            recovery_check=lambda _:False,journal_store=journal_store,
            publication_check=publication_check,sleep=sleep)
        self.write_enabled=True
    def verify_recovery(self,gates):
        return False

def factory(*,ids,tokens,initial,updated,approved,rows,verify_authorization,sleep,http=p.stage.http):
    def make(checkpoint,transport_gate):
        transport=TestTransport(ids,tokens,initial,updated,approved,rows,transport_gate,http=http)
        def publication(gates,staged):
            return (verify_authorization() is True and set(staged)==ROLES
                    and all(staged[r]["phase"] in ("staged","published_verified","backup_verified")
                    and all(staged[r][k]==rows[r][k] for k in ("project","deployment","metadata","backup","release")) for r in ROLES))
        return c.optimized_adapter(TestAdapter)(ids,transport,gate_check=lambda _:verify_authorization() is True,
            journal_store=checkpoint,publication_check=publication,sleep=sleep)
    return make

class DocsTransport:
    """Fixed dedicated document; only GET and single revision-bound append."""
    def __init__(self,document_id,token,*,authorize,http=p.stage.http):
        require(type(document_id) is str and re.fullmatch(r"[A-Za-z0-9_-]+",document_id),"invalid_document")
        require(type(token) is str and token and not any(x.isspace() for x in token),"invalid_token")
        self.base="https://docs.googleapis.com/v1/documents/"+document_id
        self.token=token;self.authorize=authorize;self.http=http;self.failed=False
    def __call__(self,method,body):
        if method=="GET":
            require(body is None,"unexpected_read_body")
            return self.http("GET",self.base,self.token,None)
        require(method=="POST" and not self.failed and self.authorize() is True,"journal_append_not_authorized")
        require(type(body) is dict and set(body)=={"writeControl","requests"},"invalid_append")
        wc=body["writeControl"];requests=body["requests"]
        require(type(wc) is dict and set(wc)=={"requiredRevisionId"} and isinstance(wc["requiredRevisionId"],str) and bool(wc["requiredRevisionId"]),"invalid_revision")
        require(type(requests) is list and len(requests)==1 and set(requests[0])=={"insertText"},"invalid_append")
        ins=requests[0]["insertText"]
        require(set(ins)=={"location","text"} and set(ins["location"])=={"index"} and type(ins["location"]["index"]) is int and ins["location"]["index"]>0,"invalid_append_location")
        text=ins["text"]
        require(type(text) is str and text.startswith("\n"+j.PREFIX) and text.endswith("\n") and len(text.splitlines())==2,"invalid_checkpoint_text")
        try:return self.http("POST",self.base+":batchUpdate",self.token,body)
        except Exception:
            self.failed=True
            raise
