"""Check read-only final preflight with the already tested synthetic integration fixture."""
import importlib.util
import sys
import unittest
from unittest.mock import patch
from pathlib import Path
def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m
p=load("preflight","prod-maintenance-final-preflight.py")
f=load("fixture","prod-maintenance-bootstrap-binding-test.py")
class Tests(unittest.TestCase):
    def setUp(self):
        self.x=f.Fixture()
        self.pin=patch.dict(p.b.e.TARGETS,{"central":self.x.pin});self.pin.start();self.addCleanup(self.pin.stop)
    def test_read_only_chain(self):
        digest=p.inspect(self.x.store,self.x.initial,self.x.wanted)
        self.assertEqual(digest,self.x.approval["prior_digest"])
        with self.assertRaisesRegex(ValueError,"journal_read_only"):self.x.store.request("POST",{})
        self.assertEqual(self.x.appends,0);self.assertEqual(self.x.mutations,[])
    def test_existing_clearance_blocks(self):
        self.x.add_approval()
        with self.assertRaisesRegex(ValueError,"existing_clearance"):p.inspect(self.x.store,self.x.initial,self.x.wanted)
        self.assertEqual(self.x.appends,0)
if __name__=="__main__":unittest.main(verbosity=2)
