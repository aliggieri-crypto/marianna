"""Synthetic private approval reader and installed guard checks."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import unittest

spec=importlib.util.spec_from_file_location("private_approval",Path(__file__).with_name("test-release-private-approval.py"))
p=importlib.util.module_from_spec(spec);sys.modules[spec.name]=p;spec.loader.exec_module(p)

class Tests(unittest.TestCase):
    def setUp(self):
        self.package={"clearance":{k:"synthetic" for k in p.q.FIELDS},"plan":{"environment":"TEST","candidate":"a"*40,"projects":{}}}
        self.package["clearance"].update(environment="TEST",candidate="a"*40)
        self.doc={"documentId":"synthetic","title":p.TITLE,"revisionId":"one","body":{"content":[{"sectionBreak":{}},{"paragraph":{"elements":[{"textRun":{"content":p.HEADER+"\n"}},{"textRun":{"content":json.dumps(self.package)+"\n"}}]}}]}}
        self.doc["tabs"]=[{"documentTab":{"body":self.doc.pop("body")}}]
        self.calls=[]
    def http(self,method,url,token,body):
        self.calls.append(method)
        self.assertEqual((method,url,token,body),("GET","https://docs.googleapis.com/v1/documents/synthetic?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS","read-only",None))
        return copy.deepcopy(self.doc)
    def reader(self):
        return p.PrivateApproval("synthetic",p.q.b.a.inventory.hashtext("synthetic"),"read-only",http=self.http)
    def test_pins_revision_and_both_records(self):
        r=self.reader();self.assertEqual(r.begin(),self.package)
        self.assertEqual(r.clearance(),self.package["clearance"]);self.assertEqual(r.plan(),self.package["plan"])
        self.assertEqual(self.calls,["GET"]*3)
        self.doc["revisionId"]="two"
        with self.assertRaisesRegex(ValueError,"private_approval_changed"):r.current()
    def test_reject_wrong_document_and_pin(self):
        with self.assertRaises(ValueError):p.PrivateApproval("synthetic","0"*64,"read-only",http=self.http)
        self.doc["title"]="other"
        with self.assertRaisesRegex(ValueError,"wrong_approval_document"):self.reader().begin()
    def test_duplicate_json_and_non_text_rejected(self):
        el=self.doc["tabs"][0]["documentTab"]["body"]["content"][1]["paragraph"]["elements"][1]
        previous=copy.deepcopy(el)
        el["textRun"]["content"]='{"clearance":{},"clearance":{},"plan":{}}'
        with self.assertRaisesRegex(ValueError,"invalid_approval_json"):self.reader().begin()
        el.clear();el.update(previous);el.clear();el["inlineObjectElement"]={}
        with self.assertRaisesRegex(ValueError,"non_text"):self.reader().begin()
    def test_view_only_without_revision_and_hidden_tab(self):
        del self.doc["revisionId"]
        r=self.reader();r.begin();self.assertEqual(r.plan(),self.package["plan"])
        self.doc["tabs"].append({"documentTab":{"body":{"content":[]}}})
        with self.assertRaisesRegex(ValueError,"unsupported_document_tabs"):r.current()
    def test_view_only_content_drift(self):
        del self.doc["revisionId"]
        r=self.reader();r.begin()
        self.doc["tabs"][0]["documentTab"]["body"]["content"][1]["paragraph"]["elements"][1]["textRun"]["content"]+=" "
        with self.assertRaisesRegex(ValueError,"private_approval_changed"):r.current()
    def test_wrong_environment_plan_rejected(self):
        self.package["plan"]["environment"]="PROD"
        self.doc["tabs"][0]["documentTab"]["body"]["content"][1]["paragraph"]["elements"][1]["textRun"]["content"]=json.dumps(self.package)
        with self.assertRaisesRegex(ValueError,"private_plan_binding_mismatch"):self.reader().begin()
    def test_changed_content_same_revision_rejected(self):
        r=self.reader();r.begin()
        self.package["plan"]["projects"]={"central":{}}
        self.doc["tabs"][0]["documentTab"]["body"]["content"][1]["paragraph"]["elements"][1]["textRun"]["content"]=json.dumps(self.package)
        with self.assertRaisesRegex(ValueError,"private_approval_changed"):r.current()
    def guard(self):
        units={k:p.boot.source(p.boot.PATCH_REF,path) for k,path in {**p.boot.REPLACE,**p.boot.ADD}.items()}
        s=p.q.b.a.engine.Snapshot("a"*64,p.q.b.a.inventory.SPECS["TEST"]["central"][2],59,units,copy.deepcopy(units),{"config":{}})
        self.state={"state":"RUNNING_IDLE","request":None,"expires":None,"expired":False,"active":None,"quiescent":False}
        self.current=s
        class Controller:
            def status(inner):return copy.deepcopy(self.state)
        return p.GuardVerifier(lambda _:self.current,Controller(),request="a"*32),{"central":s}
    def test_guard_exact_sources_and_current_status(self):
        g,initial=self.guard();self.assertTrue(g.check(initial))
        self.state.update(state="PAUSED",request="a"*32,expires=123,quiescent=True)
        self.assertTrue(g.check(initial))
        self.state["request"]="b"*32;self.assertFalse(g.check(initial))
    def test_guard_rejects_drift_and_expiry(self):
        g,initial=self.guard()
        s=copy.deepcopy(self.current);s.editor[("Codice","SERVER_JS")]="different";self.current=s
        self.assertFalse(g.check(initial))
        self.current=initial["central"];self.state.update(state="PAUSED",request="a"*32,expires=123,expired=True,quiescent=True)
        self.assertFalse(g.check(initial))

if __name__=="__main__":unittest.main(verbosity=2)
