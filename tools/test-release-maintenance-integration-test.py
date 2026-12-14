import copy
import importlib.util
from pathlib import Path
from types import SimpleNamespace
import unittest

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

i=load("integration","test-release-maintenance-integration.py")
c=load("core","incremental-release-core.py")
m=load("maintenance","notification-maintenance.py")
mf=load("maintenance_fixture","notification-maintenance-test.py")

class Fixture:
    def __init__(self):
        self.f=mf.Fixture()
        self.entry=None
        self.entries=[]
        self.mutations=[]
        self.approved=True
        self.guard=True
        self.live=True
        self.fail=None
        self.role="admin"
        self.order=[self.role]
        source={("appsscript","JSON"):"{}",("Code","SERVER_JS"):"old"}
        self.initial={self.role:SimpleNamespace(project_fingerprint="p",deployment_fingerprint="d",
            deployment_metadata={},version=1,published=source,editor=source)}
        self.actual=copy.deepcopy(self.initial)
        self.updated={self.role:dict(source,**{})}
        self.updated[self.role][("Code","SERVER_JS")]="new"
        self.rows={self.role:{"backup":None,"release":1,"phase":"published_verified","project":"p","deployment":"d","metadata":"md"}}
        self.versions={}
    def store(self,entry):
        if self.fail=="journal" and entry["phase"]=="release_checkpoint":return False
        self.entry=copy.deepcopy(entry);self.entries.append(copy.deepcopy(entry));return True
    def factory(self,checkpoint,gate):
        f=self
        class Adapter:
            environment="TEST"
            def observe(self,r):return copy.deepcopy(f.actual[r])
            def verify_gates(self,g):return f.approved
            def verify_publication(self,g,rows):return f.approved
            def checkpoint(self,rows):return checkpoint(rows)
            def mutate(self,r,a):
                if f.fail=="lost_gate":f.f.paused=False
                if not gate(r,a):raise ValueError("transport_blocked")
                f.mutations.append(a)
            def put_editor(self,r,s):
                self.mutate(r,"editor");f.actual[r].editor=copy.deepcopy(s)
            def create_version(self,r,label):
                self.mutate(r,"version");f.versions[2]=copy.deepcopy(f.actual[r].editor);return 2
            def read_version(self,r,v):return copy.deepcopy(f.versions[v])
            def point_deployment(self,r,v):
                self.mutate(r,"pointer");f.actual[r].version=v;f.actual[r].published=self.read_version(r,v)
                if f.fail=="pointer":raise TimeoutError("uncertain")
        return Adapter()
    def run(self):
        return i.integrate(core=c,maintenance=m,controller=self.f.controller,
            request=mf.REQ,expires=self.f.expiry,adapter_factory=self.factory,
            initial=self.initial,updated=self.updated,approved={self.role:{("Code","SERVER_JS")}},
            order=self.order,rows=self.rows,gates=object(),metadata_digest=lambda _: "md",
            verify_authorization=lambda:self.approved,verify_guard_compatibility=lambda:self.guard,
            store=self.store,read_store=lambda:copy.deepcopy(self.entry),verify_live=lambda:self.live,
            clock=lambda:self.f.now,sleep=self.f.sleep)
    def classify(self,known=True):
        return i.classify_recovery(entry=self.entry,controller=self.f.controller,request=mf.REQ,
            observe=lambda:self.actual,verify_known_state=lambda e,a:known)

class Tests(unittest.TestCase):
    def test_complete(self):
        f=Fixture();f.run()
        self.assertEqual(f.mutations,["editor","version","pointer"])
        self.assertEqual(f.entry["phase"],"resumed_verified")
        self.assertEqual(f.classify(),"COMPLETED_OBSERVED")
        self.assertEqual(f.f.calls.count("resume"),1)
        for action in ("editor","version","pointer"):
            self.assertTrue(any(e["journal"]["admin"]["phase"]==action+"_attempt" for e in f.entries))
    def test_uncertain_pointer(self):
        f=Fixture();f.fail="pointer"
        with self.assertRaises(TimeoutError):f.run()
        self.assertEqual(f.mutations,["editor","version","pointer"])
        self.assertEqual(f.entry["journal"]["admin"]["phase"],"pointer_attempt")
        self.assertTrue(f.f.paused)
        self.assertNotIn("resume",f.f.calls)
        self.assertEqual(f.classify(),"RECONCILED_REQUIRES_EXPLICIT_RECOVERY")
        self.assertEqual(f.classify(False),"UNKNOWN_RELEASE_STATE")
    def test_journal_failure(self):
        f=Fixture();f.fail="journal"
        with self.assertRaises(ValueError):f.run()
        self.assertEqual(f.mutations,[])
        self.assertTrue(f.f.paused)
    def test_transport_gate_lost(self):
        f=Fixture();f.fail="lost_gate"
        with self.assertRaises(ValueError):f.run()
        self.assertEqual(f.mutations,[])
        self.assertNotIn("resume",f.f.calls)
    def test_live_check_failed(self):
        f=Fixture();f.live=False
        with self.assertRaises(ValueError):f.run()
        self.assertTrue(f.f.paused)
        self.assertNotIn("resume",f.f.calls)
    def test_no_approval_or_guard(self):
        for attr in ("approved","guard"):
            f=Fixture();setattr(f,attr,False)
            with self.assertRaises(ValueError):f.run()
            self.assertEqual(f.mutations,[])
            self.assertEqual(f.f.calls,[])
    def test_existing_journal(self):
        f=Fixture();f.entry={"phase":"uncertain"}
        with self.assertRaisesRegex(ValueError,"existing_release"):f.run()
        self.assertEqual(f.mutations,[])
    def test_wrong_environment(self):
        f=Fixture();f.factory=lambda *args:SimpleNamespace(environment="PROD")
        with self.assertRaisesRegex(ValueError,"wrong_environment"):f.run()
        self.assertEqual(f.f.calls,[])
    def test_stale_marker(self):
        f=Fixture();f.entry={"request":mf.REQ,"phase":"pause_attempt"}
        controller=SimpleNamespace(status=lambda:{"active":{"stale":True},"request":mf.REQ})
        self.assertEqual(i.classify_recovery(entry=f.entry,controller=controller,request=mf.REQ,
            observe=lambda:self.fail(),verify_known_state=lambda *args:False),
            "STALE_EXECUTION_REQUIRES_MANUAL_RECONCILIATION")

if __name__=="__main__":unittest.main(verbosity=2)
