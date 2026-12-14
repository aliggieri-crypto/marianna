import copy
import importlib.util
import pathlib
import tempfile
import os
import sys
import json
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location("boot",pathlib.Path(__file__).with_name("notification-maintenance-bootstrap.py"))
b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)

class Fixture:
    def __init__(self):
        self.baseline={k:b.p.source(b.p.BASE_REF,path) for k,path in b.p.REPLACE.items()}
        self.baseline[b.p.MANIFEST]='{"timeZone":"Europe/Rome"}'
        self.baseline[("Existing","SERVER_JS")]="function existing(){}"
        self.original={**self.baseline,b.p.MANIFEST:'{"timeZone":"Europe/Rome","exceptionLogging":"STACKDRIVER"}',
          ("Existing","SERVER_JS"):"function existing(){return 1;}",("Extra","SERVER_JS"):"function extra(){}"}
        self.web,self.head=b.p.assemble(self.baseline,self.original,expected_digest=b.p.digest(self.baseline))
        self.versions={55:self.baseline,58:self.original};self.current=copy.deepcopy(self.original)
        self.active=55;self.calls=[];self.fail=None
    def version(self,v):return copy.deepcopy(self.versions[v])
    def editor(self):return copy.deepcopy(self.current)
    def target(self):return {"deploymentId":"synthetic","deploymentConfig":{"versionNumber":self.active},"entryPoints":[{"entryPointType":"WEB_APP"}],"updateTime":str(self.active)}
    def put_editor(self,source):
        self.calls.append("editor");self.current=copy.deepcopy(source)
        if self.fail=="editor":raise TimeoutError()
    def create_version(self):
        self.calls.append("version");self.versions[59]=copy.deepcopy(self.current);return 59
    def publish(self,target,v):
        self.calls.append("publish");self.active=v
        if self.fail=="publish":raise TimeoutError()
    def run(self,phase,version=None,permit=lambda:True,executor=None):
        with patch.object(b.p,"BASE_DIGEST",b.p.digest(self.baseline)),patch.object(b,"HEAD_DIGEST",b.p.digest(self.original)),patch.object(b,"WEB_DIGEST",b.p.digest(self.web)),patch.object(b,"NEXT_HEAD_DIGEST",b.p.digest(self.head)):
            # assemble's default was captured at import: supply synthetic digest explicitly.
            assemble=b.p.assemble
            with patch.object(b.p,"assemble",lambda a,h:assemble(a,h,expected_digest=b.p.digest(self.baseline))):
                return (executor or b.execute)(self,phase,version,permit=permit,sleep=lambda _:None)

class Tests(unittest.TestCase):
    def test_exact_four_phases_preserve_native_backups_and_editor_delta(self):
        f=Fixture();f.run("editor");v=f.run("version");f.run("head",v);f.run("publish",v)
        self.assertEqual(f.calls,["editor","version","editor","publish"])
        self.assertEqual(f.active,59);self.assertEqual(f.version(59),f.web);self.assertEqual(f.editor(),f.head)
        self.assertEqual(f.version(55),f.baseline);self.assertEqual(f.version(58),f.original)
        self.assertNotIn(("Extra","SERVER_JS"),f.version(59));self.assertIn(("Extra","SERVER_JS"),f.editor())
    def test_unapproved_or_drift_no_mutation(self):
        f=Fixture()
        with self.assertRaisesRegex(ValueError,"clearance"):f.run("editor",permit=lambda:False)
        f.current[("Extra","SERVER_JS")]="unknown"
        with self.assertRaisesRegex(ValueError,"editor_state_changed"):f.run("editor")
        self.assertEqual(f.calls,[])
    def test_backup_drift_blocks(self):
        f=Fixture();f.versions[58][("Extra","SERVER_JS")]="unknown"
        with self.assertRaisesRegex(ValueError,"candidate_drift|backup_changed|editor_state_changed"):f.run("editor")
        self.assertEqual(f.calls,[])
    def test_wrong_order_cannot_publish(self):
        f=Fixture();f.run("editor");v=f.run("version")
        with self.assertRaisesRegex(ValueError,"editor_state_changed"):f.run("publish",v)
        self.assertEqual(f.active,55)
    def test_uncertain_editor_write_never_retried(self):
        f=Fixture();f.fail="editor"
        with self.assertRaises(TimeoutError):f.run("editor")
        self.assertEqual(f.calls,["editor"])
        with self.assertRaisesRegex(ValueError,"editor_state_changed"):f.run("editor")
        self.assertEqual(f.calls,["editor"])
    def test_uncertain_pointer_never_retried(self):
        f=Fixture();f.run("editor");v=f.run("version");f.run("head",v);f.fail="publish"
        with self.assertRaises(TimeoutError):f.run("publish",v)
        with self.assertRaisesRegex(ValueError,"active_baseline_changed"):f.run("publish",v)
        self.assertEqual(f.calls.count("publish"),1)
    def test_request_requires_specific_approval_and_bounded_window(self):
        r=dict(operation="TEST_MAINTENANCE_BOOTSTRAP",candidate=b.p.PATCH_REF,approval="a"*32,issued=100,expires=300,quiescent=True)
        self.assertEqual(b.validate_request(r,101),r)
        for bad in ({**r,"quiescent":False},{**r,"expires":2000},{**r,"candidate":"other"}):
            with self.assertRaises(ValueError):b.validate_request(bad,101)

    def test_cli_checkpoints_and_version_result_are_distinct(self):
        f=Fixture()
        req=dict(operation="TEST_MAINTENANCE_BOOTSTRAP",candidate=b.p.PATCH_REF,approval="a"*32,issued=100,expires=300,quiescent=True)
        real_execute=b.execute
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ,{"RUNNER_TEMP":tmp,"GITHUB_RUN_ID":"1","ID_CENTRAL":"synthetic"}), patch.object(b,"read_request",return_value=req), patch.object(b.i,"oauth",return_value="synthetic"), patch.object(b,"Api",return_value=f), patch.object(b,"execute",side_effect=lambda api,phase,version,permit: f.run(phase,version,permit,executor=real_execute)):
            for phase in b.PHASES:
                with patch.object(sys,"argv",["bootstrap","checkpoint",phase]): b.main()
                root,result=b.paths()
                self.assertNotEqual(root/"version.json",result)
                self.assertEqual(json.loads((root/(phase+".json")).read_text())["phase"],phase)
                with patch.object(sys,"argv",["bootstrap","execute",phase]): b.main()
            self.assertEqual(json.loads(result.read_text()),59)
            self.assertEqual(json.loads((root/"version.json").read_text())["version"],None)
            self.assertEqual(f.calls,["editor","version","editor","publish"])
            self.assertEqual(f.editor(),f.head)

if __name__=="__main__":unittest.main(verbosity=2)
