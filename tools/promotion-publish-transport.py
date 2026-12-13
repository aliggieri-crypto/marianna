"""Separate publication transport, never creates a native version.
No live entrypoint; only the independently verified staged targets and current
private authorization can permit mutations. No deployment creation/deletion.
"""
import hashlib
import importlib.util
from pathlib import Path
import re
import urllib.parse

spec=importlib.util.spec_from_file_location("publish_stage_transport",Path(__file__).with_name("promotion-stage-transport.py"))
stage=importlib.util.module_from_spec(spec);spec.loader.exec_module(stage)
require=stage.require

class PublishTransport:
    def __init__(self,ids,tokens,targets,*,operation,write_gate,request=stage.http):
        require(operation in ("PUBLISH","RECOVERY"),"invalid_operation")
        require(set(targets)==stage.ROLES and callable(write_gate),"invalid_targets")
        for role,row in targets.items():
            require(set(row)=={"deployment","version"} and
                    re.fullmatch(r"[a-f0-9]{64}",row["deployment"]) and
                    type(row["version"]) is int and row["version"]>0,"invalid_target")
        self.ids=dict(ids)
        self.targets={r:dict(v) for r,v in targets.items()}
        self.write_gate=write_gate
        self.request=request
        self.deploy=tokens[2]
        self.stage=stage.StageTransport(ids,*tokens,write_gate=lambda r,a:a=="editor" and write_gate(r,"editor"),request=request)

    def __call__(self,kind,method,url,body):
        if method=="GET":return self.stage(kind,method,url,body)
        require(method=="PUT","publication_mutation_forbidden")
        if kind=="project":
            return self.stage(kind,method,url,body)
        parsed=urllib.parse.urlsplit(url)
        require(kind=="deployment" and parsed.scheme=="https" and parsed.netloc==stage.HOST and not parsed.query and not parsed.fragment,"publication_destination_forbidden")
        m=re.fullmatch(r"/v1/projects/([A-Za-z0-9_-]+)/deployments/([A-Za-z0-9_-]+)",parsed.path)
        require(m is not None and m[1] in self.ids.values(),"publication_project_forbidden")
        role=next(r for r,s in self.ids.items() if s==m[1])
        target=self.targets[role]
        require(hashlib.sha256(m[2].encode()).hexdigest()==target["deployment"],"publication_target_mismatch")
        require(type(body) is dict and set(body)=={"deploymentConfig"},"invalid_deployment_body")
        cfg=body["deploymentConfig"]
        require(type(cfg) is dict and set(cfg)<= {"scriptId","manifestFileName","description","versionNumber"} and
                cfg.get("scriptId")==m[1] and cfg.get("manifestFileName")=="appsscript" and
                type(cfg.get("versionNumber")) is int and cfg["versionNumber"]==target["version"] and
                ("description" not in cfg or type(cfg["description"]) is str),"publication_version_mismatch")
        require(self.write_gate(role,"pointer") is True,"publication_not_authorized")
        return self.request(method,url,self.deploy,body)
