"""Test the coordinated engine exclusively against synthetic snapshots."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import unittest
from dataclasses import replace

spec=importlib.util.spec_from_file_location("engine",Path(__file__).with_name("promotion-release-engine.py"))
e=importlib.util.module_from_spec(spec)
sys.modules[spec.name]=e
spec.loader.exec_module(e)

class Memory:
    def __init__(self):
        self.snapshots={}
        self.versions={}
        self.plan={"candidateSourceCommit":"a"*40,"projects":{}}
        self.sources={}
        self.mutations=[]
        self.checkpoints=[]
        self.gate=True
        self.recovery=True
        self.publication=True
        self.fail=None
        self.fail_checkpoint=False
        for i,role in enumerate(e.ROLES):
            access,execute,advanced=e.offline.MANIFEST[role]
            manifest={"webapp":{"access":access,"executeAs":execute}}
            if advanced: manifest["dependencies"]={"enabledAdvancedServices":[{"serviceId":"sheets"}]}
            old={("appsscript","JSON"):json.dumps(manifest),("Code","SERVER_JS"):"old "+role}
            ver=(5,3,1,3)[i]
            self.snapshots[role]=e.Snapshot(e.offline.sha(role),e.TARGETS[role],ver,old,old,{"webapp":access})
            self.versions[role]={ver:copy.deepcopy(old)}
            self.plan["projects"][role]={"version":ver,"publishedCount":2,"proposedCount":2,
                "publishedDigest":e.offline.digest(old),"operations":[
                {"name":n,"type":t,"baselineSha256":e.offline.sha(e.offline.norm(s)),
                 "action":"preserve_exact" if t=="JSON" else "compare_and_replace_if_changed"}
                for (n,t),s in old.items()]}
            self.sources[(role,("Code","SERVER_JS"))]="new "+role
        self.initial=copy.deepcopy(self.snapshots)
        self.gates=e.Gates("a"*40,"synthetic approval","synthetic backup",True,True,True,True,True,automation_quiescent=True)
    def observe(self,role):
        return copy.deepcopy(self.snapshots[role])
    def verify_gates(self,gates):
        return self.gate
    def verify_recovery(self,gates):
        return self.recovery
    def verify_publication(self,gates,journal):
        return self.publication
    def checkpoint(self,journal):
        if self.fail_checkpoint: raise RuntimeError("checkpoint failed")
        self.checkpoints.append(copy.deepcopy(journal))
    def create_version(self,role,label):
        assert self.checkpoints[-1][role]["phase"] in ("backup_attempt","version_attempt")
        self.mutations.append(("version",role))
        v=max(self.versions[role])+1
        self.versions[role][v]=copy.deepcopy(self.snapshots[role].editor)
        if self.fail==("version",role): raise TimeoutError("ambiguous response")
        return v
    def read_version(self,role,version):
        return copy.deepcopy(self.versions[role][version])
    def put_editor(self,role,source):
        assert self.checkpoints[-1][role]["phase"] in ("editor_attempt","stage_restore_attempt","publish_editor_attempt","recovery_editor_attempt")
        self.mutations.append(("editor",role))
        self.snapshots[role]=replace(self.snapshots[role],editor=copy.deepcopy(source))
        if self.fail==("editor",role): raise TimeoutError("ambiguous response")
    def point_deployment(self,role,version):
        assert self.checkpoints[-1][role]["phase"] in ("pointer_attempt","recovery_pointer_attempt")
        self.mutations.append(("pointer",role))
        self.snapshots[role]=replace(self.snapshots[role],version=version,published=self.read_version(role,version))
        if self.fail==("pointer",role): raise TimeoutError("ambiguous response")
    def stage(self):
        return e.coordinated_stage(self,self.plan,self.sources,self.gates)
    def publish(self,journal):
        return e.coordinated_publish(self,self.plan,self.sources,replace(self.gates,publication_ref="synthetic publication"),journal)
    def run(self):
        r=self.stage()
        return self.publish(r["journal"]) if r["status"]=="STAGED_AWAITING_PUBLICATION_APPROVAL" else r
    def restore(self,journal):
        return e.coordinated_recovery(self,self.plan,self.sources,self.gates,journal)

class Tests(unittest.TestCase):
    def test_release_sequence_and_recovery(self):
        a=Memory()
        r=a.run()
        self.assertEqual(r["status"],"PUBLISHED_AWAITING_LIVE_CHECKS")
        self.assertEqual(a.mutations[:4],[("version",x) for x in e.ROLES])
        self.assertEqual([x for x in a.mutations if x[0]=="pointer"],[("pointer",x) for x in e.ROLES])
        for role in e.ROLES:
            self.assertEqual(a.snapshots[role].published[("Code","SERVER_JS")],"new "+role)
            self.assertEqual(a.snapshots[role].published[("appsscript","JSON")],a.initial[role].published[("appsscript","JSON")])
            self.assertEqual(a.read_version(role,r["journal"][role]["backup"]),a.initial[role].editor)
        prior=len(a.mutations)
        self.assertEqual(a.restore(r["journal"]),"RECOVERED_AWAITING_LIVE_CHECKS")
        self.assertEqual(a.snapshots,a.initial)
        self.assertEqual([x for x in a.mutations[prior:] if x[0]=="pointer"],[("pointer",x) for x in reversed(e.ROLES)])
    def test_all_gates_and_pinned_target(self):
        for key in ("config_verified","schema_verified","maintenance_verified","new_writes_disabled","automation_quiescent"):
            a=Memory()
            a.gates=replace(a.gates,**{key:False})
            with self.assertRaises(ValueError): a.run()
            self.assertEqual(a.mutations,[])
        for key,value in (("approval_ref",""),("backup_ref",""),("candidate_commit","b"*40)):
            a=Memory()
            a.gates=replace(a.gates,**{key:value})
            with self.assertRaises(ValueError): a.run()
            self.assertEqual(a.mutations,[])
        a=Memory()
        a.gate=False
        with self.assertRaises(ValueError): a.run()
        self.assertEqual(a.mutations,[])
        a=Memory()
        a.snapshots["central"]=replace(a.snapshots["central"],deployment_fingerprint="f"*64)
        with self.assertRaisesRegex(ValueError,"deployment_fingerprint_mismatch"): a.run()
        self.assertEqual(a.mutations,[])
    def test_timeout_each_pointer_no_retry_and_recover(self):
        for role in e.ROLES:
            a=Memory()
            a.fail=("pointer",role)
            r=a.run()
            self.assertEqual(r["status"],"STOP_RECONCILE")
            self.assertEqual(a.mutations.count(("pointer",role)),1)
            self.assertEqual(a.checkpoints[-1][role]["phase"],"pointer_attempt")
            a.fail=None
            self.assertEqual(a.restore(a.checkpoints[-1]),"RECOVERED_AWAITING_LIVE_CHECKS")
            self.assertEqual(a.snapshots,a.initial)
    def test_editor_timeout_each_role(self):
        for role in e.ROLES:
            a=Memory()
            a.fail=("editor",role)
            r=a.run()
            self.assertEqual(r["status"],"STOP_RECONCILE")
            self.assertFalse(any(k=="pointer" for k,_ in a.mutations))
            a.fail=None
            self.assertEqual(a.restore(r["journal"]),"RECOVERED_AWAITING_LIVE_CHECKS")
            self.assertEqual(a.snapshots,a.initial)
    def test_version_timeout_no_retry(self):
        a=Memory()
        a.fail=("version","central")
        r=a.run()
        self.assertEqual(r["status"],"STOP_RECONCILE")
        self.assertEqual(a.mutations,[("version","central")])
        self.assertEqual(a.snapshots,a.initial)
    def test_checkpoint_failure_before_writes(self):
        a=Memory()
        a.fail_checkpoint=True
        self.assertEqual(a.run()["status"],"STOP_RECONCILE")
        self.assertEqual(a.mutations,[])
    def test_recovery_refuses_unknown_state_and_unverified_clearance(self):
        a=Memory()
        r=a.run()
        count=len(a.mutations)
        a.recovery=False
        with self.assertRaisesRegex(ValueError,"recovery_not_independently_verified"): a.restore(r["journal"])
        a.recovery=True
        original=a.snapshots["central"]
        for changed in (replace(original,editor={}),replace(original,version=999),replace(original,deployment_metadata={})):
            a.snapshots["central"]=changed
            with self.assertRaises(ValueError): a.restore(r["journal"])
            self.assertEqual(len(a.mutations),count)
        a.snapshots["central"]=original
        a.versions["central"][r["journal"]["central"]["backup"]]={}
        with self.assertRaisesRegex(ValueError,"backup_unverified"): a.restore(r["journal"])
        self.assertEqual(len(a.mutations),count)
    def test_stage_does_not_publish_and_separate_approval_required(self):
        a=Memory()
        a.gates=replace(a.gates,oauth_verified=False)
        r=a.stage()
        self.assertEqual(r["status"],"STAGED_AWAITING_PUBLICATION_APPROVAL")
        self.assertFalse(any(k=="pointer" for k,_ in a.mutations))
        self.assertEqual(a.snapshots,a.initial)
        count=len(a.mutations)
        with self.assertRaisesRegex(ValueError,"oauth_not_verified"): a.publish(r["journal"])
        a.gates=replace(a.gates,oauth_verified=True)
        with self.assertRaisesRegex(ValueError,"separate_publication_approval_missing"):
            e.coordinated_publish(a,a.plan,a.sources,a.gates,r["journal"])
        a.publication=False
        with self.assertRaisesRegex(ValueError,"publication_not_independently_verified"):a.publish(r["journal"])
        self.assertEqual(len(a.mutations),count)
        a.publication=True
        self.assertEqual(a.publish(r["journal"])["status"],"PUBLISHED_AWAITING_LIVE_CHECKS")
    def test_staged_editor_is_restored_before_next_role(self):
        a=Memory()
        r=a.stage()
        self.assertEqual(r["status"],"STAGED_AWAITING_PUBLICATION_APPROVAL")
        self.assertEqual(a.snapshots,a.initial)
        for role in e.ROLES:
            self.assertEqual(a.mutations.count(("editor",role)),2)
            self.assertEqual(a.read_version(role,r["journal"][role]["release"])[("Code","SERVER_JS")],"new "+role)
        self.assertEqual(a.restore(r["journal"]),"RECOVERED_AWAITING_LIVE_CHECKS")
        self.assertEqual(a.snapshots,a.initial)
    def test_all_staged_versions_reconciled_before_publication(self):
        a=Memory()
        r=a.stage()
        count=len(a.mutations)
        a.versions["staff"][r["journal"]["staff"]["release"]]={}
        with self.assertRaisesRegex(ValueError,"staged_version_drift"):a.publish(r["journal"])
        self.assertEqual(len(a.mutations),count)
    def test_concurrent_editor_change_stops_before_backup(self):
        a=Memory()
        a.snapshots["staff"]=replace(a.snapshots["staff"],editor={})
        with self.assertRaisesRegex(ValueError,"editor_drift"): a.run()
        self.assertEqual(a.mutations,[])

if __name__=="__main__":
    unittest.main(verbosity=2)
