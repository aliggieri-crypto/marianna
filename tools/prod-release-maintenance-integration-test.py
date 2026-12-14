"""Synthetic release orchestration tests; no credentials or real requests."""
import copy
from pathlib import Path
import runpy
from types import SimpleNamespace
import unittest

here=Path(__file__).parent
i=runpy.run_path(str(here/"prod-release-maintenance-integration.py"))
core=SimpleNamespace(**runpy.run_path(str(here/"incremental-release-core.py")))
entry=i["integrate"]
# Modify only the isolated function namespace for synthetic fixture pins.
g=entry.__globals__

class Fixture:
    def __init__(self):
        self.now=1000
        self.expires=1000000
        self.request="a"*32
        self.candidate="b"*40
        self.entry=None;self.entries=[];self.mutations=[];self.calls=[]
        self.paused=False;self.authorized=True;self.fail=None
        self.order=["central","admin","personal","staff"]
        self.initial={}
        for role in self.order:
            source={("appsscript","JSON"):"{}",("Codice","SERVER_JS"):role+"-old"}
            self.initial[role]=SimpleNamespace(project_fingerprint=i["digest"](role+"p"),
                deployment_fingerprint=i["digest"](role+"d"),deployment_metadata={"role":role},
                version=i["VERSIONS"][role],published=source,editor=source)
        self.actual=copy.deepcopy(self.initial)
        self.updated={k:copy.deepcopy(v.published) for k,v in self.initial.items()}
        self.updated["admin"][("Codice","SERVER_JS")]="admin-new"
        self.approved={"admin":{("Codice","SERVER_JS")}}
        self.rows={k:{"backup":None,"release":v.version,"phase":"published_verified","project":v.project_fingerprint,
            "deployment":v.deployment_fingerprint,"metadata":i["digest"](v.deployment_metadata)} for k,v in self.initial.items()}
        self.versions={}
        central=self.initial["central"]
        g["GUARD_DIGEST"]=i["source_digest"](central.published)
        g["GUARD_IDENTITY"]=(central.project_fingerprint,central.deployment_fingerprint,i["digest"](central.deployment_metadata))
    def status(self):
        return {"state":"PAUSED" if self.paused else "RUNNING_IDLE",
                "request":self.request if self.paused else None,
                "expires":self.expires if self.paused else None,
                "expired":False,"active":None,"quiescent":self.paused}
    def pause(self,req):
        self.calls.append("pause");self.paused=True
        return self.status()
    def resume(self,req):
        self.calls.append("resume");self.paused=False
        return self.status()
    def store(self,entry):
        if self.fail=="journal" and entry["phase"]=="release_checkpoint":return False
        self.entry=copy.deepcopy(entry);self.entries.append(copy.deepcopy(entry));return True
    def factory(self,checkpoint,gate,claim):
        f=self
        class Adapter:
            environment="PROD"
            def observe(self,r):return copy.deepcopy(f.actual[r])
            def verify_gates(self,g):return f.authorized
            def verify_publication(self,g,rows):return f.authorized
            def checkpoint(self,rows):return checkpoint(rows)
            def mutate(self,r,a):
                if f.fail=="lost_gate":f.paused=False
                if f.fail=="revoked":f.authorized=False
                if f.fail=="expired":f.now=f.expires
                if f.fail=="foreign":f.request="f"*32
                if f.fail=="tampered":f.updated["admin"][("Codice","SERVER_JS")]="unapproved"
                claim(r,a);f.mutations.append((r,a))
                if f.fail=="duplicate":claim(r,a)
            def put_editor(self,r,s):
                self.mutate(r,"editor");f.actual[r].editor=copy.deepcopy(s)
            def create_version(self,r,label):
                self.mutate(r,"version");v=f.initial[r].version+1
                f.versions[r,v]=copy.deepcopy(f.actual[r].editor);return v
            def read_version(self,r,v):return copy.deepcopy(f.versions[r,v])
            def point_deployment(self,r,v):
                self.mutate(r,"pointer");f.actual[r].version=v
                f.actual[r].published=self.read_version(r,v)
                if f.fail=="pointer":raise TimeoutError()
        return Adapter()
    def run(self):
        return entry(core=core,controller=self,request=self.request,expires=self.expires,candidate=self.candidate,
                     adapter_factory=self.factory,initial=self.initial,updated=self.updated,approved=self.approved,
                     order=self.order,rows=self.rows,gates=object(),metadata_digest=i["digest"],
                     verify_authorization=lambda binding:self.authorized and binding["candidate"]==self.candidate,
                     store=self.store,read_store=lambda:copy.deepcopy(self.entry),
                     verify_live=lambda:self.fail!="live",clock=lambda:self.now,sleep=lambda _:None)

class Tests(unittest.TestCase):
    def setUp(self):
        self.pins=(g["GUARD_DIGEST"],g["GUARD_IDENTITY"])
    def tearDown(self):
        g["GUARD_DIGEST"],g["GUARD_IDENTITY"]=self.pins
    def test_complete(self):
        f=Fixture();result=f.run()
        self.assertEqual(result["status"],"RELEASE_VERIFIED_NOTIFICATIONS_RUNNING")
        self.assertEqual(f.mutations,[("admin",a) for a in ("editor","version","pointer")])
        self.assertEqual(f.calls,["pause","resume"])
        self.assertEqual(f.actual["central"],f.initial["central"])
        self.assertEqual(f.entry["phase"],"resumed_verified")
        self.assertEqual(len(f.entries),11)
        for n,e in enumerate(f.entries):
            self.assertEqual(e["sequence"],n+1)
            self.assertEqual(e["previous"],f.entries[n-1]["digest"] if n else "0"*64)
            self.assertEqual(e["digest"],i["digest"]({k:v for k,v in e.items() if k!="digest"}))
    def test_guard_drift_before_pause(self):
        f=Fixture();f.initial["central"].published[("Codice","SERVER_JS")]="different"
        f.initial["central"].editor=f.initial["central"].published
        f.updated["central"]=copy.deepcopy(f.initial["central"].published)
        with self.assertRaisesRegex(ValueError,"guard_baseline_changed"):f.run()
        self.assertEqual(f.calls,[])
    def test_bridge_write_blocked(self):
        f=Fixture();f.updated["central"][("Codice","SERVER_JS")]="different"
        f.approved["central"]={("Codice","SERVER_JS")}
        with self.assertRaisesRegex(ValueError,"bridge_change_requires_separate_procedure"):f.run()
        self.assertEqual(f.calls,[])
    def test_wrong_version_blocked(self):
        f=Fixture();f.initial["admin"].version=5;f.rows["admin"]["release"]=5
        with self.assertRaisesRegex(ValueError,"baseline_version_changed"):f.run()
        self.assertEqual(f.calls,[])
    def test_approval_required(self):
        f=Fixture();f.authorized=False
        with self.assertRaisesRegex(ValueError,"authorization_unverified"):f.run()
        self.assertEqual(f.calls,[])
    def test_previous_attempt_blocked(self):
        f=Fixture();f.entry={"phase":"uncertain"}
        with self.assertRaisesRegex(ValueError,"existing_release"):f.run()
        self.assertEqual(f.calls,[])
    def test_no_write_without_gate(self):
        for reason in ("lost_gate","revoked","expired","foreign","tampered","journal"):
            with self.subTest(reason=reason):
                f=Fixture();f.fail=reason
                with self.assertRaises(ValueError):f.run()
                self.assertEqual(f.mutations,[])
                self.assertNotIn("resume",f.calls)
    def test_duplicate_mutation_blocked(self):
        f=Fixture();f.fail="duplicate"
        with self.assertRaisesRegex(ValueError,"mutation_not_authorized"):f.run()
        self.assertEqual(f.mutations,[("admin","editor")])
        self.assertNotIn("resume",f.calls)
    def test_pointer_uncertain_no_replay_or_resume(self):
        f=Fixture();f.fail="pointer"
        with self.assertRaises(TimeoutError):f.run()
        self.assertEqual(len(f.mutations),3)
        self.assertTrue(f.paused)
        self.assertEqual(f.entry["journal"]["admin"]["phase"],"pointer_attempt")
        self.assertNotIn("resume",f.calls)
    def test_live_check_failed(self):
        f=Fixture();f.fail="live"
        with self.assertRaisesRegex(ValueError,"live_checks_unverified"):f.run()
        self.assertTrue(f.paused)
        self.assertNotIn("resume",f.calls)
    def test_wrong_environment(self):
        f=Fixture();f.factory=lambda *args:SimpleNamespace(environment="TEST")
        with self.assertRaisesRegex(ValueError,"wrong_environment"):f.run()
        self.assertEqual(f.calls,[])

if __name__=="__main__":unittest.main(verbosity=2)
