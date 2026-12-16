"""Google Apps Script adapter for the coordinated release engine.
The only live entrypoint is TEST observation using the existing authorized
read path. No production writer or gate authority is enabled here.
"""
import copy
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import time
import urllib.parse

def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(filename))
    module=importlib.util.module_from_spec(spec)
    sys.modules[name]=module
    spec.loader.exec_module(module)
    return module

inventory=load("promotion_inventory","promotion-source-inventory.py")
engine=load("promotion_engine","promotion-release-engine.py")
require=engine.require
ROLES=engine.ROLES
BASE="https://script.googleapis.com/v1/projects/"
TEST_DIGESTS={
    "admin":"c88a8d65a067605d2d3071f9ca233ee80055384e094a39f175d92e4ec7533fbf",
    "personal":"8d3a5624ec3258e977c071b6711af16030083e54a6d735979c0e83732c86af38",
    "central":"5f01c93663520bcbd61eca145f934a4d21c2c4a205a97f3a478dce224e85c7ae",
    "staff":"6bdff32c06d055459db9f56ecb2180b55ff4f3e061b174f52e3d0eeea6b1a5eb",
}

class GoogleAdapter:
    """Transport injected; no credentials, gate authorizations or journal values logged.
    A future approved caller must provide independent gate/recovery verification
    and a durable private checkpoint store. There is deliberately no default
    writer and no production entrypoint. Synthetic tests exercise request shapes.
    """
    def __init__(self,environment,ids,request,*,gate_check=None,recovery_check=None,
                 journal_store=None,publication_check=None,write_enabled=False,sleep=time.sleep):
        require(environment in inventory.SPECS,"unknown_environment")
        require(set(ids)==set(ROLES) and len(set(ids.values()))==4,"project_set_invalid")
        require(all(isinstance(x,str) and re.fullmatch(r"[A-Za-z0-9_-]+",x)
                    for x in ids.values()),"project_id_invalid")
        require(not write_enabled or (environment=="PROD" and callable(gate_check)
                and callable(recovery_check) and callable(journal_store) and callable(publication_check)),"writer_not_configured")
        self.environment=environment
        self.ids=dict(ids)
        self.request=request
        self.gate_check=gate_check
        self.recovery_check=recovery_check
        self.journal_store=journal_store
        self.publication_check=publication_check
        self._publication_journal=None
        self.write_enabled=write_enabled
        self.sleep=sleep
        self._verified_gates=None
        self._recovering=False
        self._last={}
        self._checkpoint=None

    def _base(self,role):
        require(role in self.ids,"unknown_role")
        return BASE+urllib.parse.quote(self.ids[role],safe="")

    def _get(self,role,kind,suffix=""):
        return self.request(kind,"GET",self._base(role)+suffix,None)

    def _identity(self,role):
        sid=self.ids[role]
        title,_,_=inventory.SPECS[self.environment][role]
        m=self._get(role,"project")
        actual=m.get("title","").strip().casefold().replace("–","-").replace("—","-")
        require(m.get("scriptId")==sid and actual==title,"project_identity_mismatch")
        if role=="staff" and self.environment=="PROD":
            require(inventory.hashtext(m.get("parentId",""))==inventory.STAFF_PROD_PARENT,
                    "archive_parent_mismatch")
        return m

    def _list_target(self,role):
        sid=self.ids[role]
        _,_,pin=inventory.SPECS[self.environment][role]
        page=None
        seen=set()
        found=[]
        for _ in range(100):
            suffix="/deployments"+("?" + urllib.parse.urlencode({"pageToken":page}) if page else "")
            doc=self._get(role,"deployment",suffix)
            for item in doc.get("deployments",[]):
                cfg=item.get("deploymentConfig",{})
                require(cfg.get("scriptId")==sid,"deployment_identity_mismatch")
                ver=cfg.get("versionNumber")
                if type(ver) is int and ver>0 and any(x.get("entryPointType")=="WEB_APP" for x in item.get("entryPoints",[])):
                    found.append(item)
            page=doc.get("nextPageToken")
            if not page: break
            require(page not in seen,"pagination_cycle")
            seen.add(page)
        else: raise ValueError("pagination_limit")
        require(len(found)==1,"deployment_ambiguity")
        target=found[0]
        did=target.get("deploymentId","")
        require(isinstance(did,str) and re.fullmatch(r"[A-Za-z0-9_-]+",did)
                and inventory.hashtext(did)==pin,"deployment_fingerprint_mismatch")
        return target

    def _target(self,role):
        target=self._list_target(role)
        did=target["deploymentId"]
        direct=self._get(role,"deployment","/deployments/"+urllib.parse.quote(did,safe=""))
        require(direct==target,"deployment_read_disagreement")
        return target

    def read_version(self,role,version):
        require(type(version) is int and version>0,"invalid_version")
        return inventory.source_map(self._get(role,"project","/content?"+urllib.parse.urlencode({"versionNumber":version})),self.ids[role])

    def _editor(self,role):
        return inventory.source_map(self._get(role,"project","/content"),self.ids[role])

    def _once(self,role):
        meta=self._identity(role)
        target=self._target(role)
        cfg=target["deploymentConfig"]
        version=cfg["versionNumber"]
        active=self.read_version(role,version)
        editor=self._editor(role)
        if role=="staff" and self.environment=="TEST":
            guard=re.findall(r"testSpreadsheetId\s*:\s*['\"]([^'\"]+)['\"]",active.get(("Codice","SERVER_JS"),""))
            require(len(guard)==1 and guard[0]==meta.get("parentId"),"test_archive_parent_mismatch")
        did=target["deploymentId"]
        require(self._get(role,"deployment","/deployments/"+urllib.parse.quote(did,safe=""))==target,
                "deployment_changed_during_read")
        md={"config":{k:v for k,v in cfg.items() if k!="versionNumber"},
            "entryPoints":copy.deepcopy(target.get("entryPoints",[]))}
        snap=engine.Snapshot(inventory.hashtext(self.ids[role]),inventory.hashtext(did),version,active,editor,md)
        return snap,target

    def observe(self,role):
        # Two complete consecutive matching reads, bounded. No mutation retries.
        prev=None
        # Google deployment list and direct GET may briefly disagree after PUT.
        # Retry ONLY complete reads; never repeat a PUT or accept disagreement.
        for i,delay in enumerate((0,2,5,10,20,30)):
            if delay:self.sleep(delay)
            try:
                current,target=self._once(role)
            except ValueError as exc:
                if str(exc) not in ("deployment_read_disagreement","deployment_changed_during_read"):raise
                prev=None
                if i==5:raise
                continue
            if current==prev:
                self._last[role]=(copy.deepcopy(current),copy.deepcopy(target))
                return current
            prev=current
        raise ValueError("unstable_observation")

    def verify_gates(self,gates):
        self._verified_gates=None
        self._publication_journal=None
        if not self.write_enabled or not self.gate_check(gates): return False
        self._verified_gates=gates
        return True

    def verify_publication(self,gates,journal):
        self._publication_journal=None
        if not self.write_enabled or self._verified_gates!=gates or not self.publication_check(gates,journal):
            return False
        self._publication_journal=copy.deepcopy(journal)
        return True

    def verify_recovery(self,gates):
        self._recovering=False
        if not self.verify_gates(gates) or not self.recovery_check(gates): return False
        self._recovering=True
        return True

    def _permit(self):
        require(self.write_enabled and self._verified_gates is not None
                and self.gate_check(self._verified_gates),"live_write_not_authorized")
        if self._recovering:
            require(self.recovery_check(self._verified_gates),"recovery_not_authorized")

    def checkpoint(self,journal):
        self._permit()
        # The external private durable store must acknowledge the checkpoint.
        require(self.journal_store(copy.deepcopy(journal)) is True,"checkpoint_not_persisted")
        self._checkpoint=copy.deepcopy(journal)

    def _before(self,role,phases):
        self._permit()
        require(self._checkpoint is not None and
                self._checkpoint.get(role,{}).get("phase") in phases,"mutation_without_checkpoint")
        require(role in self._last,"missing_prior_observation")
        old,oldtarget=self._last[role]
        actual,target=self._once(role)
        require(actual==old and target==oldtarget,"state_changed_before_mutation")
        require(actual.project_fingerprint==self._checkpoint[role]["project"] and
                actual.deployment_fingerprint==self._checkpoint[role]["deployment"],
                "checkpoint_identity_mismatch")
        return target

    def create_version(self,role,label):
        require(label in ("pre-release backup","reviewed candidate"),"unknown_version_label")
        self._before(role,("backup_attempt",) if label=="pre-release backup" else ("version_attempt",))
        result=self.request("project","POST",self._base(role)+"/versions",{"description":"Marianna coordinated "+label})
        ver=result.get("versionNumber")
        require(result.get("scriptId")==self.ids[role] and type(ver) is int and ver>0,
                "invalid_version_response")
        return ver

    def put_editor(self,role,source):
        self._before(role,("editor_attempt","stage_restore_attempt","publish_editor_attempt","recovery_editor_attempt"))
        phase=self._checkpoint[role]["phase"]
        if phase=="publish_editor_attempt":
            require(self._publication_journal is not None and self.publication_check(self._verified_gates,self._publication_journal),"publication_not_authorized")
        if phase=="recovery_editor_attempt":
            require(self._recovering,"recovery_not_authorized")
        require(("appsscript","JSON") in source,"manifest_missing")
        require(source[("appsscript","JSON")]==self._last[role][0].editor[("appsscript","JSON")],
                "manifest_change_forbidden")
        body={"files":[{"name":n,"type":t,"source":s} for (n,t),s in sorted(source.items())]}
        result=self.request("project","PUT",self._base(role)+"/content",body)
        require(inventory.source_map(result,self.ids[role])==source,"editor_response_mismatch")

    def point_deployment(self,role,version):
        target=self._before(role,("pointer_attempt","recovery_pointer_attempt"))
        if self._checkpoint[role]["phase"]=="pointer_attempt":
            require(self._publication_journal is not None
                    and self._publication_journal[role]["phase"]=="staged"
                    and self._publication_journal[role]["release"]==version
                    and self.publication_check(self._verified_gates,self._publication_journal),
                    "publication_not_authorized")
        else:
            require(self._recovering,"recovery_not_authorized")
        require(type(version) is int and version>0,"invalid_version")
        cfg=target["deploymentConfig"]
        config={k:cfg[k] for k in ("scriptId","manifestFileName","description") if k in cfg}
        config["versionNumber"]=version
        did=target["deploymentId"]
        result=self.request("deployment","PUT",self._base(role)+"/deployments/"+urllib.parse.quote(did,safe=""),{"deploymentConfig":config})
        require(result.get("deploymentId")==did and result.get("deploymentConfig")==config,
                "deployment_response_mismatch")

def readonly_test():
    require(os.environ.get("GITHUB_REF")=="refs/heads/dev-ottimizzazione","wrong_branch")
    # Same existing credential references as the previously approved TEST inventory.
    project=inventory.oauth("PROJECT_TOKEN",inventory.SCOPES["TEST"])
    deployment=inventory.oauth("DEPLOY_TOKEN",inventory.DEPLOY_SCOPE)
    def request(kind,method,url,body):
        require(method=="GET" and body is None and kind in ("project","deployment"),"read_only_transport")
        return inventory.api_get(url,project if kind=="project" else deployment)
    ids={role:os.environ["ID_"+role.upper()].strip() for role in ROLES}
    adapter=GoogleAdapter("TEST",ids,request)
    for role in ROLES:
        s=adapter.observe(role)
        require(s.version==inventory.SPECS["TEST"][role][1],"test_version_changed")
        require(inventory.digest(s.published)==TEST_DIGESTS[role],"test_source_changed")
        print("TEST",role,"version",s.version,"stable source and target verified",
              "editor_delta",sum(s.published.get(k)!=s.editor.get(k) for k in s.published.keys()|s.editor.keys()),flush=True)
    print("Four TEST observations verified. Read-only; no live writes or source exports.",flush=True)

if __name__=="__main__":
    try:
        require(sys.argv[1:]==["--observe-test"],"unsupported_command")
        readonly_test()
    except Exception as exc:
        # Never print a server body, identifier, URL, source or credential.
        print("Observation blocked:",type(exc).__name__,str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]+",str(exc)) else "",flush=True)
        sys.exit(1)
