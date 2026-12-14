"""Clearance binding and complete offline composition tests."""
import copy
import importlib.util
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m

q=load("clearance","test-release-clearance.py")
f=load("bound_fixture","test-release-bound-transport-test.py")
CAND="f"*40
REQ=f.mf.REQ

class Tests(unittest.TestCase):
    def setUp(self):
        self.x=f.Fixture()
        for module in (q.b.a.inventory,f.b.a.inventory):
            p=patch.object(module,"SPECS",self.x.specs);p.start();self.addCleanup(p.stop)
        self.x.prepare()
        self.verified=True
        self.guard=True
        self.live=True
        self.record={"operation":"TEST_INCREMENTAL_RELEASE","environment":"TEST","candidate":CAND,
            "request":REQ,"run":"123","attempt":"1","journal":q.b.a.inventory.hashtext("synthetic"),
            "roles":q.describe(self.x.initial,self.x.updated,self.x.approved),"order":list(q.ORDER),
            "approval":"synthetic_approval","issued":self.x.f.now-1,"expires":self.x.f.expiry,
            "evidence":{k:"synthetic_"+k for k in q.EVIDENCE}}
    def clearance(self):
        return q.Clearance(lambda:copy.deepcopy(self.record),candidate=CAND,request=REQ,run="123",
            attempt="1",document_id="synthetic",roles=q.describe(self.x.initial,self.x.updated,self.x.approved),
            verify_evidence=lambda *_:self.verified,clock=lambda:self.x.f.now)
    def run_release(self,**kwargs):
        args=dict(candidate=CAND,request=REQ,run_id="123",attempt="1",document_id="synthetic",
            ids=self.x.ids,tokens=("read","write","deploy"),docs_token="docs",
            read_approval=lambda:copy.deepcopy(self.record),
            materialize=lambda commit,initial:(self.x.updated,self.x.approved),
            verify_evidence=lambda *_:self.verified,verify_guard=lambda _:self.guard,
            verify_live=lambda *_:self.live,controller=self.x.f.controller,clock=lambda:self.x.f.now,
            sleep=self.x.f.sleep,http=self.x.http)
        args.update(kwargs);return q.run(**args)
    def test_exact_approval_and_revocation(self):
        c=self.clearance();c.begin();self.assertTrue(c.check())
        self.verified=False;self.assertFalse(c.check())
        self.verified=True;self.record["approval"]="changed_approval";self.assertFalse(c.check())
    def test_reject_mismatch_and_missing_evidence(self):
        for key,value in (("environment","PROD"),("candidate","e"*40),("journal","0"*64),
                          ("run","124"),("attempt","2"),("roles",{}),("evidence",{}),
                          ("expires",self.x.f.now)):
            previous=copy.deepcopy(self.record);self.record[key]=value
            with self.assertRaises(ValueError):self.clearance().begin()
            self.record=previous
    def test_complete_composition(self):
        self.run_release()
        self.assertEqual(len(self.x.writes()),3)
        self.assertEqual(self.x.active["admin"],4)
        self.assertEqual(self.x.doc.posts,11)
        self.assertEqual(self.x.f.calls.count("resume"),1)
    def test_no_write_without_clearance(self):
        self.verified=False
        with self.assertRaises(ValueError):self.run_release()
        self.assertEqual(self.x.writes(),[]);self.assertEqual(self.x.doc.posts,0)
        self.assertEqual(self.x.f.calls,[])
    def test_unreconciled_head_stops_before_pause(self):
        self.x.editor["central"][("Codice","SERVER_JS")]="unreviewed"
        with self.assertRaisesRegex(ValueError,"unreconciled_editor"):self.run_release()
        self.assertEqual(self.x.writes(),[]);self.assertEqual(self.x.f.calls,[])
    def test_guard_change_forbidden(self):
        updated=copy.deepcopy(self.x.updated);updated["central"][("Codice","SERVER_JS")]="new"
        approved=copy.deepcopy(self.x.approved);approved["central"]={("Codice","SERVER_JS")}
        with self.assertRaisesRegex(ValueError,"maintenance_guard_change_forbidden"):
            self.run_release(materialize=lambda *_:(updated,approved))
        self.assertEqual(self.x.writes(),[]);self.assertEqual(self.x.f.calls,[])
    def test_no_guard_no_pause(self):
        self.guard=False
        with self.assertRaisesRegex(ValueError,"guard_unverified"):self.run_release()
        self.assertEqual(self.x.writes(),[]);self.assertEqual(self.x.f.calls,[])
    def test_failed_live_verification_keeps_pause(self):
        self.live=False
        with self.assertRaises(ValueError):self.run_release()
        self.assertEqual(len(self.x.writes()),3)
        self.assertTrue(self.x.f.paused);self.assertNotIn("resume",self.x.f.calls)
    def test_candidate_drift_rejected(self):
        updated=copy.deepcopy(self.x.updated);updated["admin"][("Codice","SERVER_JS")]="different"
        with self.assertRaisesRegex(ValueError,"clearance_scope_mismatch"):
            self.run_release(materialize=lambda *_:(updated,self.x.approved))
        self.assertEqual(self.x.writes(),[]);self.assertEqual(self.x.f.calls,[])

if __name__=="__main__":unittest.main(verbosity=2)
