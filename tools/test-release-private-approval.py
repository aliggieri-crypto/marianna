"""Read-only private TEST approval source and installed guard verifier.

The approval document must be owner controlled, separately provisioned and
accessible through an authorized read-only credential. No creation, sharing,
credential acquisition, or release entrypoint is provided here.
"""
import copy
import importlib.util
import json
from pathlib import Path
import re
import sys

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m

q=load("private_clearance","test-release-clearance.py")
boot=load("private_bootstrap","notification-maintenance-bootstrap-plan.py")
require=q.require
TITLE="Marianna - autorizzazione privata rilascio TEST"
HEADER="MARIANNA TEST PRIVATE APPROVAL V1"

def unique(pairs):
    out={}
    for k,v in pairs:
        require(k not in out,"duplicate_json_key")
        out[k]=v
    return out

class PrivateApproval:
    def __init__(self,document_id,document_pin,token,*,http=q.b.p.stage.http):
        require(type(document_id) is str and re.fullmatch(r"[A-Za-z0-9_-]+",document_id),"invalid_document")
        require(q.hexstr(document_pin,64) and q.b.a.inventory.hashtext(document_id)==document_pin,"approval_document_pin_mismatch")
        require(type(token) is str and token and not any(c.isspace() for c in token),"invalid_token")
        self.id,self.token,self.http=document_id,token,http
        self.url="https://docs.googleapis.com/v1/documents/"+document_id+"?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS"
        self.pinned=None
    def read(self):
        doc=self.http("GET",self.url,self.token,None)
        require(type(doc) is dict and doc.get("documentId")==self.id and doc.get("title")==TITLE,"wrong_approval_document")
        revision=doc.get("revisionId")
        require(revision is None or (type(revision) is str and bool(revision)),"invalid_revision")
        # View-only users do not receive revisionId. Compare exact text digest
        # as well as parsed contents on every read, without requiring edit access.
        tabs=doc.get("tabs")
        require(type(tabs) is list and len(tabs)==1 and not tabs[0].get("childTabs"),"unsupported_document_tabs")
        body=tabs[0].get("documentTab",{}).get("body",{}).get("content")
        require(type(body) is list and bool(body),"invalid_document_body")
        pieces=[]
        for item in body:
            require(type(item) is dict,"invalid_document_element")
            # Google Docs normally returns an initial section break.
            if "sectionBreak" in item and not pieces:continue
            require("paragraph" in item,"non_text_approval_document")
            elements=item["paragraph"].get("elements")
            require(type(elements) is list and bool(elements),"invalid_paragraph")
            for el in elements:
                s=el.get("textRun",{}).get("content")
                require(type(s) is str,"non_text_approval_element")
                pieces.append(s)
        raw="".join(pieces)
        require(len(raw)<=100000,"approval_document_too_large")
        lines=raw.splitlines()
        require(bool(lines) and lines[0]==HEADER,"missing_approval_header")
        try:r=json.loads("\n".join(lines[1:]),object_pairs_hook=unique)
        except (ValueError,TypeError):raise ValueError("invalid_approval_json") from None
        require(type(r) is dict and set(r)=={"clearance","plan"},"invalid_approval_package")
        require(type(r["clearance"]) is dict and set(r["clearance"])==q.FIELDS,"invalid_clearance")
        plan=r["plan"]
        require(type(plan) is dict and set(plan)=={"environment","candidate","projects"} and
                plan["environment"]==r["clearance"]["environment"]=="TEST" and
                plan["candidate"]==r["clearance"]["candidate"],"private_plan_binding_mismatch")
        return (revision,q.b.a.inventory.hashtext(raw)),r
    def begin(self):
        require(self.pinned is None,"approval_already_pinned")
        self.pinned=self.read()
        return copy.deepcopy(self.pinned[1])
    def current(self):
        require(self.pinned is not None,"approval_not_pinned")
        observed=self.read()
        require(observed==self.pinned,"private_approval_changed")
        return copy.deepcopy(observed[1])
    def clearance(self):
        return self.current()["clearance"]
    def plan(self):
        return self.current()["plan"]

class GuardVerifier:
    """Check exact installed guard units in both native editor and web version.

    A signed status verifies communication with the pinned TEST controller.
    It cannot by itself prove trigger schedule, absence of sends or archive
    configuration. Those remain separate required evidence.
    """
    def __init__(self,observe,controller,*,request,read_source=boot.source):
        require(q.hexstr(request,32),"invalid_request")
        self.observe,self.controller,self.request=observe,controller,request
        self.units={k:read_source(boot.PATCH_REF,path) for k,path in {**boot.REPLACE,**boot.ADD}.items()}
    def check(self,initial):
        try:
            before=initial["central"]
            current=self.observe("central")
            require(current.project_fingerprint==before.project_fingerprint and
                current.deployment_fingerprint==before.deployment_fingerprint==q.b.a.inventory.SPECS["TEST"]["central"][2]
                and current.deployment_metadata==before.deployment_metadata,"guard_target_drift")
            require(current.editor==current.published,"unreconciled_editor")
            require(all(current.editor.get(k)==v and current.published.get(k)==v for k,v in self.units.items()),"installed_guard_mismatch")
            state=q.m.validate_status(self.controller.status())
            require(not state["expired"] and not(state["active"] and state["active"]["stale"]),"uncertain_guard_state")
            require(state["request"] in (None,self.request),"foreign_maintenance")
            return True
        except Exception:return False
