"""Rehearse the pinned entrypoint against existing synthetic HTTP/Docs fixtures."""
import importlib.util
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    mod=importlib.util.module_from_spec(spec);sys.modules[name]=mod;spec.loader.exec_module(mod);return mod

r=load("runner","prod-maintenance-reviewed-runner.py")
fixture=load("runner_fixture","prod-maintenance-bootstrap-binding-test.py")
class Tests(unittest.TestCase):
    def setUp(self):
        self.f=fixture.Fixture()
        self.f.store.candidate=r.CANDIDATE
        self.f.approval["candidate"]=r.CANDIDATE
        b=r.b
        row=b.checkpoint_row("editor_attempt",self.f.initial,self.f.wanted,None)
        for p in (patch.object(b,"BASE_DIGEST",b.o.digest(self.f.base)),
                  patch.object(b,"PIN",self.f.pin),
                  patch.dict(b.e.TARGETS,{"central":self.f.pin}),
                  patch.dict(r.a.inventory.SPECS["PROD"],{"central":("marianna - ponte archivio prod",7,self.f.pin)}),
                  patch.object(r,"RESULT",row["candidate"]),
                  patch.object(r,"IDENTITY",tuple(row[k] for k in ("project","deployment","metadata"))),
                  patch.object(r,"PRIOR",self.f.approval["prior_digest"])):
            p.start();self.addCleanup(p.stop)
        self.now=0
        self.budget=self.make_budget()
    def make_budget(self):
        return r.Budget(clock=lambda:self.now,sleep=self.sleep)
    def sleep(self,delay):self.now+=delay
    def install(self,http=None):
        return r.install_reviewed(self.f.ids,self.f.tokens,self.f.store,self.f.request,http=http or self.f.http,budget=self.budget,clock=lambda:self.f.now)
    def inspect(self,version=None):
        return r.inspect_recovery(self.f.ids,self.f.tokens,http=self.f.http,budget=self.make_budget(),known_version=version)
    def test_exact_install_and_measured_budget(self):
        self.f.add_approval()
        self.assertEqual(self.install(),8)
        self.assertEqual(self.budget.count["script_write"],3)
        self.assertEqual(self.budget.count["docs_write"],4)
        self.assertLess(self.budget.count["script_get"],120)
        self.assertLess(self.budget.count["docs_get"],60)
        self.assertGreaterEqual(self.now,1.3*(sum(self.budget.count.values())-1)-0.00001)
        print("SYNTHETIC_REQUEST_COUNTS",self.budget.count,flush=True)
        self.assertEqual(self.inspect(8),"PUBLISHED_CANDIDATE")
        self.assertEqual(self.inspect(),"UNKNOWN_STOP")
    def test_missing_approval_and_wrong_pin(self):
        with self.assertRaisesRegex(ValueError,"clearance"):self.install()
        self.assertEqual(self.f.mutations,[])
        self.assertEqual(self.f.appends,0)
    def test_wrong_digest_prevents_writes(self):
        self.f.add_approval()
        with patch.object(r,"RESULT","0"*64):
            with self.assertRaisesRegex(ValueError,"pinned_digest"):self.install()
        self.assertEqual(self.f.mutations,[])
        self.assertEqual(self.f.appends,0)
    def test_budget_and_quota_stop_without_retry(self):
        self.f.add_approval()
        calls=[]
        def http(*args):
            calls.append(args[0])
            raise TimeoutError("synthetic quota or timeout")
        with self.assertRaises(TimeoutError):self.install(http)
        self.assertEqual(calls,["GET"])
        self.assertTrue(self.budget.failed)
        self.assertEqual(self.f.mutations,[])
        with self.assertRaisesRegex(ValueError,"latched"):self.budget.call("script_get",lambda:None)
    def test_budget_exhaustion(self):
        self.f.add_approval()
        self.budget.limits["script_get"]=2
        with self.assertRaisesRegex(ValueError,"budget_exhausted"):self.install()
        self.assertEqual(self.budget.count["script_get"],2)
        self.assertEqual(self.f.mutations,[])
    def test_lost_editor_reconciliation_never_replays(self):
        self.f.add_approval();self.f.fail="editor"
        with self.assertRaises(TimeoutError):self.install()
        self.assertEqual(len(self.f.mutations),1)
        self.assertTrue(self.budget.failed)
        self.assertEqual(self.inspect(),"EDITOR_CANDIDATE")
        self.assertEqual(len(self.f.mutations),1)
    def test_baseline_and_unknown_recovery(self):
        self.assertEqual(self.inspect(),"BASELINE")
        self.f.head["drift","SERVER_JS"]="unapproved"
        self.assertEqual(self.inspect(),"UNKNOWN_STOP")
        self.assertEqual(self.f.mutations,[])
if __name__=="__main__":unittest.main(verbosity=2)
