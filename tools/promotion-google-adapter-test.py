"""Synthetic API tests: no network or credentials."""
import copy
import importlib.util
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
import urllib.parse

spec=importlib.util.spec_from_file_location("adapter",Path(__file__).with_name("promotion-google-adapter.py"))
a=importlib.util.module_from_spec(spec)
sys.modules[spec.name]=a
spec.loader.exec_module(a)

class Api:
    def __init__(self):
        self.ids={r:"synthetic_"+r for r in a.ROLES}
        self.dids={r:"synthetic_deployment_"+r for r in a.ROLES}
        self.specs=copy.deepcopy(a.inventory.SPECS)
        for env in self.specs:
            for r in a.ROLES:
                title,ver,_=self.specs[env][r]
                self.specs[env][r]=(title,ver,a.inventory.hashtext(self.dids[r]))
        self.parent="synthetic_parent"
        self.role="admin"
        self.calls=[]
        self.gate=True
        self.publication=True
        self.saved=[]
        self.fail_store=False
        self.duplicate=False
        self.disagree=False
        self.editor=[{"name":"appsscript","type":"JSON","source":"{}"},{"name":"Code","type":"SERVER_JS","source":"old"}]
        self.versions={3:copy.deepcopy(self.editor)}
        self.version=3
        self.wrong_identity=False
        self.timeout=False
    def target(self,r):
        return {"deploymentId":self.dids[r],"deploymentConfig":{"scriptId":self.ids[r],"versionNumber":self.version,"description":"keep","manifestFileName":"appsscript"},"entryPoints":[{"entryPointType":"WEB_APP","webApp":{"url":"https://example.invalid"}}]}
    def request(self,kind,method,url,body):
        self.calls.append((kind,method,url,copy.deepcopy(body)))
        parsed=urllib.parse.urlparse(url)
        assert parsed.scheme=="https" and parsed.netloc=="script.googleapis.com"
        parts=parsed.path.split("/")
        sid=parts[3]
        r=next(k for k,v in self.ids.items() if v==sid)
        suffix="/".join(parts[4:])
        if method=="GET":
            if not suffix:
                return {"scriptId":"wrong" if self.wrong_identity else sid,"title":self.specs["PROD"][r][0],"parentId":self.parent}
            if suffix=="deployments":
                d=self.target(r)
                return {"deployments":[d,d] if self.duplicate else [d]}
            if suffix.startswith("deployments/"):
                d=self.target(r)
                if self.disagree:d["deploymentConfig"]["description"]="changed"
                return d
            if suffix=="content":
                q=urllib.parse.parse_qs(parsed.query)
                files=self.versions[int(q["versionNumber"][0])] if q else self.editor
                return {"scriptId":sid,"files":copy.deepcopy(files)}
        if method=="POST" and suffix=="versions":
            v=max(self.versions)+1
            self.versions[v]=copy.deepcopy(self.editor)
            if self.timeout:raise TimeoutError("synthetic response lost")
            return {"scriptId":sid,"versionNumber":v}
        if method=="PUT" and suffix=="content":
            self.editor=copy.deepcopy(body["files"])
            return {"scriptId":sid,"files":copy.deepcopy(self.editor)}
        if method=="PUT" and suffix.startswith("deployments/"):
            self.version=body["deploymentConfig"]["versionNumber"]
            return self.target(r)
        raise AssertionError("Unexpected synthetic request")
    def store(self,journal):
        if self.fail_store:return False
        self.saved.append(copy.deepcopy(journal))
        return True
    def adapter(self,writable=False):
        return a.GoogleAdapter("PROD",self.ids,self.request,write_enabled=writable,
            gate_check=lambda _:self.gate,recovery_check=lambda _:self.gate,
            journal_store=self.store,publication_check=lambda _g,_j:self.publication,sleep=lambda _:None)

class Tests(unittest.TestCase):
    def setUp(self):
        self.api=Api()
        self.p=patch.object(a.inventory,"SPECS",self.api.specs)
        self.p.start()
        self.addCleanup(self.p.stop)
        self.parent=patch.object(a.inventory,"STAFF_PROD_PARENT",a.inventory.hashtext(self.api.parent))
        self.parent.start()
        self.addCleanup(self.parent.stop)
    def writes(self):
        return [c for c in self.api.calls if c[1]!="GET"]
    def checkpoint(self,x,s,phase):
        x.checkpoint({"admin":{"phase":phase,"project":s.project_fingerprint,"deployment":s.deployment_fingerprint}})
    def test_stable_observation_read_only(self):
        x=self.api.adapter()
        s=x.observe("admin")
        self.assertEqual(s.version,3)
        self.assertEqual(s.editor,s.published)
        self.assertEqual(len([c for c in self.api.calls if c[2].endswith("/content")]),2)
        self.assertEqual(self.writes(),[])
        self.assertFalse(x.verify_gates(object()))
        with self.assertRaisesRegex(ValueError,"live_write_not_authorized"):x.create_version("admin","pre-release backup")
        self.assertEqual(self.writes(),[])
    def test_identity_and_deployment_disagreement(self):
        for key in ("wrong_identity","duplicate","disagree"):
            setattr(self.api,key,True)
            with self.assertRaises(ValueError):self.api.adapter().observe("admin")
            setattr(self.api,key,False)
        self.assertEqual(self.writes(),[])
    def test_transient_deployment_disagreement_reconciles_read_only(self):
        x=self.api.adapter()
        request=self.api.request
        remaining=[1]
        def once(kind,method,url,body):
            result=request(kind,method,url,body)
            if method=="GET" and "/deployments/" in url and remaining[0]:
                remaining[0]-=1
                result["deploymentConfig"]["versionNumber"]=2
            return result
        x.request=once
        result=x.observe("admin")
        self.assertEqual(result.version,3)
        self.assertEqual(remaining,[0])
        self.assertEqual(self.writes(),[])
    def test_test_environment_cannot_write(self):
        with self.assertRaisesRegex(ValueError,"writer_not_configured"):
            a.GoogleAdapter("TEST",self.api.ids,self.api.request,write_enabled=True,
                gate_check=lambda _:True,recovery_check=lambda _:True,journal_store=lambda _:True)
        self.assertEqual(self.writes(),[])
    def test_checkpoint_and_fresh_observation_required(self):
        x=self.api.adapter(True)
        s=x.observe("admin")
        self.assertTrue(x.verify_gates(object()))
        with self.assertRaisesRegex(ValueError,"mutation_without_checkpoint"):x.create_version("admin","pre-release backup")
        self.api.fail_store=True
        with self.assertRaisesRegex(ValueError,"checkpoint_not_persisted"):self.checkpoint(x,s,"backup_attempt")
        self.api.fail_store=False
        self.checkpoint(x,s,"backup_attempt")
        self.api.editor[1]["source"]="concurrent edit"
        with self.assertRaisesRegex(ValueError,"state_changed_before_mutation"):x.create_version("admin","pre-release backup")
        self.assertEqual(self.writes(),[])
    def test_synthetic_write_shapes_and_preserved_metadata(self):
        x=self.api.adapter(True)
        s=x.observe("admin")
        self.assertTrue(x.verify_gates(object()))
        self.checkpoint(x,s,"backup_attempt")
        v=x.create_version("admin","pre-release backup")
        self.assertEqual(x.read_version("admin",v),s.editor)
        s=x.observe("admin")
        self.checkpoint(x,s,"editor_attempt")
        candidate=dict(s.editor)
        candidate[("Code","SERVER_JS")]="new"
        x.put_editor("admin",candidate)
        s=x.observe("admin")
        self.checkpoint(x,s,"version_attempt")
        release=x.create_version("admin","reviewed candidate")
        self.assertEqual(x.read_version("admin",release),candidate)
        s=x.observe("admin")
        staged={"admin":{"phase":"staged","release":release}}
        self.checkpoint(x,s,"pointer_attempt")
        with self.assertRaisesRegex(ValueError,"publication_not_authorized"):
            x.point_deployment("admin",release)
        self.assertTrue(x.verify_publication(x._verified_gates,staged))
        self.api.publication=False
        with self.assertRaisesRegex(ValueError,"publication_not_authorized"):
            x.point_deployment("admin",release)
        self.api.publication=True
        x.point_deployment("admin",release)
        end=x.observe("admin")
        self.assertEqual(end.published,candidate)
        self.assertEqual(end.deployment_metadata,s.deployment_metadata)
        self.assertEqual([c[1] for c in self.writes()],["POST","PUT","POST","PUT"])
    def test_manifest_change_and_revoked_gate(self):
        x=self.api.adapter(True)
        s=x.observe("admin")
        self.assertTrue(x.verify_gates(object()))
        self.checkpoint(x,s,"editor_attempt")
        candidate=dict(s.editor);candidate[("appsscript","JSON")]="changed"
        with self.assertRaisesRegex(ValueError,"manifest_change_forbidden"):x.put_editor("admin",candidate)
        self.api.gate=False
        with self.assertRaisesRegex(ValueError,"live_write_not_authorized"):x.put_editor("admin",s.editor)
        self.assertEqual(self.writes(),[])
    def test_ambiguous_mutation_not_retried(self):
        x=self.api.adapter(True)
        s=x.observe("admin")
        self.assertTrue(x.verify_gates(object()))
        self.checkpoint(x,s,"backup_attempt")
        self.api.timeout=True
        with self.assertRaises(TimeoutError):x.create_version("admin","pre-release backup")
        self.assertEqual(len(self.writes()),1)
        self.assertEqual(len(self.api.versions),2)
    def test_parent_mismatch(self):
        x=self.api.adapter()
        self.api.parent="other_parent"
        with self.assertRaisesRegex(ValueError,"archive_parent_mismatch"):x.observe("staff")
        self.assertEqual(self.writes(),[])

if __name__=="__main__":
    unittest.main(verbosity=2)
