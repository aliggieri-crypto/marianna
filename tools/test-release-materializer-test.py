"""Offline exact Git materializer and native backup reconciliation tests."""
import copy
import importlib.util
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

spec=importlib.util.spec_from_file_location("materializer",Path(__file__).with_name("test-release-materializer.py"))
m=importlib.util.module_from_spec(spec);sys.modules[spec.name]=m;spec.loader.exec_module(m)

class Tests(unittest.TestCase):
    def setUp(self):
        self.commit=m.git("rev-parse","HEAD").decode().strip()
        self.path="backend/Admin.html"
        self.blob=m.git("rev-parse",self.commit+":"+self.path).decode().strip()
        self.source=m.read_unit(self.commit,self.path,self.blob)
        self.initial={}
        for role in m.ROLES:
            files={m.MANIFEST:"{}",("Codice","SERVER_JS"):"preserved native code"}
            if role=="admin":files[("Admin","HTML")]="old"
            self.initial[role]=m.q.b.a.engine.Snapshot(m.inv.hashtext(role+" project"),m.inv.SPECS["TEST"][role][2],3,files,copy.deepcopy(files),{"config":{"description":"keep"}})
        self.plan={"environment":"TEST","candidate":self.commit,"projects":{}}
        for role,s in self.initial.items():
            wanted=copy.deepcopy(s.published);ops=[]
            if role=="admin":
                wanted[("Admin","HTML")]=self.source
                ops=[{"name":"Admin","type":"HTML","before":m.inv.hashtext("old"),"path":self.path,"blob":self.blob}]
            self.plan["projects"][role]={"version":s.version,"project":s.project_fingerprint,"deployment":s.deployment_fingerprint,"metadata":m.q.b.j.digest(s.deployment_metadata),"baseline":m.inv.digest(s.published),"result":m.inv.digest(wanted),"patch":ops}
    def run_plan(self):
        return m.materialize(self.commit,self.initial,self.plan)
    def test_exact_git_patch_preserves_all_other_units(self):
        updated,approved=self.run_plan()
        self.assertEqual(approved,{"admin":{("Admin","HTML")}})
        self.assertEqual(updated["admin"][("Admin","HTML")],self.source)
        self.assertEqual(updated["admin"][("Codice","SERVER_JS")],"preserved native code")
        for r in m.ROLES-{"admin"}:self.assertEqual(updated[r],self.initial[r].published)
        self.assertEqual(self.initial["admin"].published[("Admin","HTML")],"old")
    def test_drift_in_untouched_role_stops(self):
        self.initial["staff"].published[("Codice","SERVER_JS")]="drift"
        self.initial["staff"].editor[("Codice","SERVER_JS")]="drift"
        with self.assertRaisesRegex(ValueError,"baseline_binding_mismatch"):self.run_plan()
    def test_exact_blob_required(self):
        self.plan["projects"]["admin"]["patch"][0]["blob"]="0"*40
        with self.assertRaisesRegex(ValueError,"candidate_blob_mismatch"):self.run_plan()
    def test_wrong_role_mapping_rejected(self):
        self.plan["projects"]["admin"]["patch"][0]["path"]="promotion-candidate/admin/Admin.html"
        with self.assertRaisesRegex(ValueError,"unexpected_unit_mapping"):self.run_plan()
    def test_wrong_result_digest_rejected(self):
        self.plan["projects"]["admin"]["result"]="0"*64
        with self.assertRaisesRegex(ValueError,"candidate_digest_mismatch"):self.run_plan()
    def test_manifest_guard_and_duplicate_forbidden(self):
        original=copy.deepcopy(self.plan)
        for name,kind,role in (("appsscript","JSON","admin"),("Codice","SERVER_JS","central"),("ManutenzioneNotificheTest","SERVER_JS","central")):
            self.plan=copy.deepcopy(original)
            self.plan["projects"][role]["patch"].append({"name":name,"type":kind,"before":None,"path":self.path,"blob":self.blob})
            with self.assertRaises(ValueError):self.run_plan()
        self.plan=copy.deepcopy(original)
        self.plan["projects"]["admin"]["patch"]*=2
        with self.assertRaisesRegex(ValueError,"forbidden_or_duplicate_unit"):self.run_plan()
    def test_unreconciled_editor_stops(self):
        self.initial["central"].editor[("Extra","SERVER_JS")]="unreviewed"
        with self.assertRaisesRegex(ValueError,"unreconciled_editor"):self.run_plan()
    def test_reconciliation_preserves_all_three_deltas(self):
        p=m.boot.p
        pub={k:p.source(p.BASE_REF,path) for k,path in p.REPLACE.items()}
        pub[m.MANIFEST]='{"timeZone":"Europe/Rome"}'
        pub[("Existing","SERVER_JS")]="function existing(){}"
        head={**pub,m.MANIFEST:'{"timeZone":"Europe/Rome","exceptionLogging":"STACKDRIVER"}',("Existing","SERVER_JS"):"function existing(){return 1;}",("Extra","SERVER_JS"):"function extra(){}"}
        with patch.object(p,"BASE_DIGEST",p.digest(pub)),patch.object(m.boot,"HEAD_DIGEST",p.digest(head)):
            web,next_head=p.assemble(pub,head,expected_digest=p.digest(pub))
            original=p.assemble
            with patch.object(p,"assemble",side_effect=lambda a,b:original(a,b,expected_digest=p.digest(pub))),patch.object(m.boot,"WEB_DIGEST",p.digest(web)),patch.object(m.boot,"NEXT_HEAD_DIGEST",p.digest(next_head)):
                report=m.reconciliation(pub,head,web,next_head)
                self.assertEqual(report["status"],"BLOCKED_UNREVIEWED_HEAD")
                self.assertEqual(len(report["units"]),3)
                self.assertFalse(report["ordinary_release_allowed"])
                self.assertFalse(report["automatic_head_write_allowed"])
                self.assertNotIn("function extra",str(report))
                altered=copy.deepcopy(next_head);altered.pop(("Extra","SERVER_JS"))
                with self.assertRaises(ValueError):m.reconciliation(pub,head,web,altered)
                with self.assertRaisesRegex(ValueError,"native_backup_drift"):m.reconciliation(pub,web,web,next_head)

if __name__=="__main__":unittest.main(verbosity=2)
