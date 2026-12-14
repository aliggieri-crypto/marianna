"""Synthetic rehearsal; real Git candidate, fake manifest, no credentials."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
spec=importlib.util.spec_from_file_location("bootstrap",Path(__file__).with_name("prod-maintenance-bootstrap-plan.py"))
b=importlib.util.module_from_spec(spec);sys.modules[spec.name]=b;spec.loader.exec_module(b)

class Memory:
    def __init__(self,initial):
        self.initial=initial;self.head=copy.deepcopy(initial.editor);self.active=7
        self.versions={7:copy.deepcopy(initial.published)}
        self.actions=[];self.records=[];self.fail=None
    def observe(self,role):
        assert role=="central"
        return b.e.Snapshot(self.initial.project_fingerprint,self.initial.deployment_fingerprint,
            self.active,copy.deepcopy(self.versions[self.active]),copy.deepcopy(self.head),self.initial.deployment_metadata)
    def read_version(self,role,v):
        assert role=="central"
        return copy.deepcopy(self.versions[v])
    def checkpoint(self,row):
        self.records.append(copy.deepcopy(row));return True
    def before(self,role,action,phase):
        assert role=="central" and self.records[-1]["phase"]==phase
        self.actions.append(action)
    def put_editor(self,role,source):
        self.before(role,"editor","editor_attempt" if source!=self.initial.published else "recovery_editor_attempt")
        self.head=copy.deepcopy(source)
        if self.fail=="editor":raise TimeoutError("synthetic lost editor response")
    def create_version(self,role,label):
        self.before(role,"version","version_attempt")
        assert label=="reviewed candidate"
        v=max(self.versions)+1;self.versions[v]=copy.deepcopy(self.head)
        if self.fail=="version":raise TimeoutError("synthetic lost native version response")
        return v
    def point_deployment(self,role,version):
        self.before(role,"pointer","pointer_attempt" if version!=7 else "recovery_pointer_attempt")
        self.active=version
        if self.fail=="pointer":raise TimeoutError("synthetic lost pointer response")

class Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        c=b.generated()
        plan=json.loads((b.ROOT/"promotion-release-plan.json").read_text())
        base={}
        for op in plan["projects"]["central"]["operations"]:
            k=(op["name"],op["type"])
            if k==b.MANIFEST:
                base[k]=json.dumps({"webapp":{"access":"ANYONE_ANONYMOUS","executeAs":"USER_DEPLOYING"},
                    "dependencies":{"enabledAdvancedServices":[{"serviceId":"sheets"}]}})
            else:
                base[k]=b.o.git("show","9589f37b6990cd649cdd20a173b5f44bf6875485:"+op["candidatePath"]).decode()
        cls.base=base;cls.candidate=b.assemble_exact(base,c)
        cls.initial=b.e.Snapshot("a"*64,b.PIN,7,base,base,{"fixture":True})
    def setUp(self):
        self.api=Memory(self.initial)
        # Production digest remains pinned. Substitute only for the synthetic manifest.
        self.pin=patch.object(b,"BASE_DIGEST",b.o.digest(self.base));self.pin.start();self.addCleanup(self.pin.stop)
    def install(self,permit=lambda _:True,checkpoint=None):
        return b.install(self.api,self.initial,self.candidate,permit=permit,checkpoint=checkpoint or self.api.checkpoint)
    def recovery(self,v,permit=lambda _:True):
        return b.recover(self.api,self.initial,self.candidate,v,permit=permit,checkpoint=self.api.checkpoint)
    def test_exact_scope_and_native_backup(self):
        self.assertEqual(len(self.base),17);self.assertEqual(len(self.candidate),19)
        self.assertEqual(self.candidate[b.MANIFEST],self.base[b.MANIFEST])
        self.assertEqual({k for k in self.candidate if self.base.get(k)!=self.candidate[k]},set(b.REPLACE)|set(b.ADD))
        self.assertEqual(self.install(),8)
        self.assertEqual(self.api.actions,["editor","version","pointer"])
        self.assertEqual([x["phase"] for x in self.api.records],["editor_attempt","version_attempt","pointer_attempt","published_verified"])
        self.assertEqual(self.api.versions[7],self.base)
    def test_denial_checkpoint_or_baseline_drift(self):
        with self.assertRaisesRegex(ValueError,"clearance"):self.install(lambda _:False)
        with self.assertRaisesRegex(ValueError,"checkpoint"):self.install(checkpoint=lambda _:False)
        self.api.head["unexpected"]="drift"
        with self.assertRaisesRegex(ValueError,"observed_state"):self.install()
        self.assertEqual(self.api.actions,[])
    def test_expired_clearance_after_checkpoint(self):
        with self.assertRaisesRegex(ValueError,"clearance"):self.install(lambda _:not self.api.records)
        self.assertEqual(self.api.actions,[])
    def test_lost_version_response_stops_without_retry(self):
        self.api.fail="version"
        with self.assertRaises(TimeoutError):self.install()
        self.assertEqual(self.api.actions,["editor","version"])
        self.assertEqual(self.api.active,7);self.assertIn(8,self.api.versions)
        self.assertEqual(b.classify(self.initial,self.candidate,self.api.observe("central")),"EDITOR_CANDIDATE")
        with self.assertRaises(ValueError):self.install()
        self.assertEqual(self.api.actions,["editor","version"])
    def test_lost_pointer_requires_reconciliation_and_separate_recovery(self):
        self.api.fail="pointer"
        with self.assertRaises(TimeoutError):self.install()
        self.assertEqual(self.api.actions,["editor","version","pointer"])
        self.assertEqual(b.classify(self.initial,self.candidate,self.api.observe("central")),"UNKNOWN_STOP")
        self.assertEqual(b.classify(self.initial,self.candidate,self.api.observe("central"),8),"PUBLISHED_CANDIDATE")
        self.api.fail=None
        with self.assertRaisesRegex(ValueError,"clearance"):self.recovery(8,lambda _:False)
        self.assertEqual(self.api.actions,["editor","version","pointer"])
        self.assertEqual(self.recovery(8),"RECOVERED")
        self.assertEqual(self.api.actions,["editor","version","pointer","editor","pointer"])
        self.assertEqual(self.api.active,7);self.assertEqual(self.api.head,self.base)
        self.assertEqual(self.api.versions[8],self.candidate)
    def test_editor_only_recovery_never_moves_pointer(self):
        self.api.fail="editor"
        with self.assertRaises(TimeoutError):self.install()
        self.api.fail=None;self.assertEqual(self.recovery(None),"RECOVERED")
        self.assertEqual(self.api.actions,["editor","editor"])
        self.assertEqual(self.api.active,7)
    def test_refuse_unknown_or_already_restored(self):
        with self.assertRaisesRegex(ValueError,"recovery_state"):self.recovery(None)
        self.api.head["unknown"]="drift"
        with self.assertRaisesRegex(ValueError,"recovery_state"):self.recovery(None)
        self.assertEqual(self.api.actions,[])
    def test_actual_production_digest_not_inferred_from_fixture(self):
        self.pin.stop()
        with self.assertRaisesRegex(ValueError,"baseline_source_drift"):b.materialize(self.initial,self.base)
        self.assertEqual(self.api.actions,[])
if __name__=="__main__":unittest.main(verbosity=2)
