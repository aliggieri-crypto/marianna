"""Synthetic tests for the configuration contract; never use real properties."""
import copy
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location("preflight",Path(__file__).with_name("promotion-configuration-preflight.py"))
p=importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)

class Tests(unittest.TestCase):
    def setUp(self):
        self.ids={r:"synthetic_"+r for r in p.ROLES}
        specs=copy.deepcopy(p.inventory.SPECS)
        for r in p.ROLES:
            title,ver,_=specs["PROD"][r]
            specs["PROD"][r]=(title,ver,p.sha(self.ids[r]))
        self.patches=[patch.object(p.inventory,"SPECS",specs),
                      patch.object(p.inventory,"STAFF_PROD_PARENT",p.sha("synthetic_archive"))]
        for x in self.patches:
            x.start()
            self.addCleanup(x.stop)
        self.bridge="https://script.google.com/macros/s/synthetic_central/exec"
        self.staff_url="https://script.google.com/macros/s/synthetic_staff/exec"
        self.cfg={
            "admin":{"ENVIRONMENT":"PROD","ADMIN_EMAIL":"owner@example.test","ADMIN_EXTRA_EMAILS":"helper@example.test",
                     "ADMIN_BRIDGE_URL":self.bridge,"ADMIN_BRIDGE_SECRET":"a"*64},
            "personal":{"ENVIRONMENT":"PROD","PORTAL_USER_EMAIL":"holder@example.test","BRIDGE_URL":self.bridge,"BRIDGE_SECRET":"a"*64},
            "central":{"ENVIRONMENT":"PROD","PROD_ARCHIVE_ID":"synthetic_archive","SPREADSHEET_ID":"synthetic_archive",
                       "ADMIN_EMAIL":"owner@example.test","ADMIN_EXTRA_EMAILS":"helper@example.test",
                       "PORTAL_USER_EMAIL":"holder@example.test","BRIDGE_SECRET":"a"*64},
            "staff":{"ENVIRONMENT":"PROD","PROD_ARCHIVE_ID":"synthetic_archive","SPREADSHEET_ID":"synthetic_archive",
                     "STAFF_URL":self.staff_url,"STAFF_LINK_SALT":"s"*32,"STAFF_LINK_SARA":"b"*64,"STAFF_LINK_SONIA":"c"*64},
        }
    def check(self,stage="initial"):
        return p.inspect_configuration(self.cfg,stage)
    def stage(self):
        self.cfg["central"]["STAFF_CENTRAL_SECRET_PROD"]="d"*64
        self.cfg["staff"]["STAFF_CENTRAL_SECRET_PROD"]="d"*64
        self.cfg["staff"]["STAFF_CENTRAL_URL_PROD"]=self.bridge
    def test_initial_and_staged(self):
        self.assertTrue(all(self.check().values()))
        self.assertFalse(self.check("staged")["new_staff_pair_consistent"])
        self.stage()
        self.assertTrue(all(self.check("staged").values()))
    def test_reject_partial_or_reused_staff_key(self):
        self.cfg["central"]["STAFF_CENTRAL_SECRET_PROD"]="d"*64
        self.assertFalse(self.check()["new_staff_pair_consistent"])
        self.stage()
        self.cfg["central"]["STAFF_CENTRAL_SECRET_PROD"]="a"*64
        self.cfg["staff"]["STAFF_CENTRAL_SECRET_PROD"]="a"*64
        self.assertFalse(self.check("staged")["new_staff_pair_consistent"])
    def test_environment_archive_and_url_pins(self):
        self.cfg["staff"]["ENVIRONMENT"]="DEV"
        self.cfg["staff"]["SPREADSHEET_ID"]="wrong"
        self.cfg["admin"]["ADMIN_BRIDGE_URL"]=self.staff_url
        result=self.check()
        for key in ("all_roles_prod","archive_ids_agree","bridge_urls_pinned"):
            self.assertFalse(result[key])
        self.cfg["central"]["PROD_ARCHIVE_ID"]="wrong"
        self.assertFalse(self.check()["archive_matches_bound_parent"])
    def test_identities_and_keys(self):
        self.cfg["admin"]["ADMIN_EMAIL"]="different@example.test"
        self.cfg["admin"]["ADMIN_EXTRA_EMAILS"]=""
        self.cfg["personal"]["PORTAL_USER_EMAIL"]="different@example.test"
        self.cfg["personal"]["BRIDGE_SECRET"]="z"*64
        result=self.check()
        for key in ("admin_owner_consistent","admin_allowlist_consistent","portal_identity_consistent","bridge_keys_consistent"):
            self.assertFalse(result[key])
    def test_links_flags_uncertain_state(self):
        self.cfg["staff"]["STAFF_LINK_SONIA"]=self.cfg["staff"]["STAFF_LINK_SARA"]
        self.cfg["staff"]["STAFF_CENTRAL_WRITES_PROD"]="true"
        self.cfg["central"]["SHIFT_CORRECTIONS_UNCERTAIN_PROD"]="synthetic_uncertain"
        result=self.check()
        for key in ("staff_links_distinct","new_write_flags_closed","no_uncertain_correction"):
            self.assertFalse(result[key])
    def test_headers_missing_journal_only_initial(self):
        headers=p.schema_from_candidate()
        self.assertEqual(len(headers["Prestazioni"]),22)
        self.assertEqual(len(headers["Persone"]),8)
        self.assertEqual(len(headers["Registro correzioni prestazioni"]),7)
        self.assertTrue(all(p.inspect_headers(headers,"staged").values()))
        del headers["Registro correzioni prestazioni"]
        self.assertTrue(all(p.inspect_headers(headers).values()))
        self.assertFalse(p.inspect_headers(headers,"staged")["Registro correzioni prestazioni"])
        headers["Audit"].reverse()
        self.assertFalse(p.inspect_headers(headers)["Audit"])
    def test_output_is_boolean_only(self):
        original=copy.deepcopy(self.cfg)
        result=self.check()
        self.assertTrue(all(type(v) is bool for v in result.values()))
        self.assertEqual(original,self.cfg)
    def test_invalid_input(self):
        with self.assertRaises(ValueError):p.inspect_configuration({}, "initial")
        with self.assertRaises(ValueError):p.inspect_configuration(self.cfg, "invalid")
    def test_service_scan_conservative(self):
        self.assertEqual(p.services("MailApp.getRemainingDailyQuota(); Sheets.Spreadsheets.batchUpdate();"),{"MailApp","Sheets"})
        self.assertEqual(p.services("Sheets is a spreadsheet;"),set())

if __name__=="__main__":
    unittest.main(verbosity=2)
