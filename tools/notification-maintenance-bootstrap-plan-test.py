import importlib.util
import pathlib
import unittest

spec=importlib.util.spec_from_file_location("plan",pathlib.Path(__file__).with_name("notification-maintenance-bootstrap-plan.py"))
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)

class Tests(unittest.TestCase):
    def setUp(self):
        self.pub={k:p.source(p.BASE_REF,path) for k,path in p.REPLACE.items()}
        self.pub[p.MANIFEST]='{"timeZone":"Europe/Rome"}'
        self.pub[("Existing","SERVER_JS")]="function existing(){}"
        self.head={**self.pub,p.MANIFEST:'{"timeZone":"Europe/Rome","exceptionLogging":"STACKDRIVER"}',
          ("Existing","SERVER_JS"):"function existing(){return 1;}",
          ("Extra","SERVER_JS"):"function extra(){}"}
        self.pin=p.digest(self.pub)
    def assemble(self):
        return p.assemble(self.pub,self.head,expected_digest=self.pin)
    def test_exact_patches_and_separate_manifests(self):
        candidate,head=self.assemble()
        self.assertEqual(p.changes(self.pub,candidate),set(p.REPLACE)|set(p.ADD))
        self.assertEqual(p.changes(self.head,head),set(p.REPLACE)|set(p.ADD))
        self.assertNotIn(("Extra","SERVER_JS"),candidate)
        self.assertEqual(head[("Extra","SERVER_JS")],self.head[("Extra","SERVER_JS")])
        self.assertEqual(candidate[("Existing","SERVER_JS")],self.pub[("Existing","SERVER_JS")])
        self.assertEqual(head[("Existing","SERVER_JS")],self.head[("Existing","SERVER_JS")])
        self.assertEqual(candidate[p.MANIFEST],self.pub[p.MANIFEST])
        self.assertEqual(head[p.MANIFEST],self.head[p.MANIFEST])
        self.assertEqual(p.changes(candidate,head),p.changes(self.pub,self.head))
    def test_extra_editor_change_blocks(self):
        self.head[("Another","SERVER_JS")]="unknown"
        with self.assertRaisesRegex(ValueError,"delta_changed"):self.assemble()
    def test_overlapping_editor_change_blocks(self):
        del self.head[("Extra","SERVER_JS")]
        self.head[next(iter(p.REPLACE))]="unknown"
        with self.assertRaisesRegex(ValueError,"unit_drift"):self.assemble()
    def test_published_drift_blocks(self):
        self.pub[("Existing","SERVER_JS")]="changed"
        with self.assertRaisesRegex(ValueError,"baseline_mismatch"):self.assemble()
    def test_mismatched_known_source_blocks_even_with_digest(self):
        k=next(iter(p.REPLACE))
        self.pub[k]=self.head[k]="changed"
        self.pin=p.digest(self.pub)
        with self.assertRaisesRegex(ValueError,"reference_mismatch"):self.assemble()
    def test_actual_patched_handler_retains_test_contract(self):
        c,h=self.assemble()
        n=c[("NotifichePonteTest","SERVER_JS")]
        self.assertIn("function inviaNotificheProgrammateTest()",n)
        self.assertIn("notifMaintenanceRunTest_(props,inviaNotificheCorpoTest_)",n)
        self.assertIn("newTrigger('inviaNotificheProgrammateTest')",n)
        self.assertIn("maintenanceNotificationsV1",c[("Codice","SERVER_JS")])
        for k in p.ADD:self.assertEqual(c[k],h[k])

if __name__=="__main__":unittest.main(verbosity=2)
