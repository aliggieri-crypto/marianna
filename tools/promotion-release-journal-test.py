"""Checkpoint callback tests, with synthetic Google API and no secrets."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import unittest

def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(filename))
    module=importlib.util.module_from_spec(spec)
    sys.modules[name]=module
    spec.loader.exec_module(module)
    return module

j=load("release_journal","promotion-release-journal.py")
a=load("adapter_tests","promotion-google-adapter-test.py")

def sample():
    return {role:{"backup":None,"release":None,"phase":"baseline",
                  "project":j.sha("synthetic-project-"+role),
                  "deployment":j.sha("synthetic-deployment-"+role),
                  "metadata":j.sha("synthetic-metadata-"+role)} for role in j.ROLES}

class FakeDocs:
    def __init__(self):
        self.text="BLOCCATO PRIMA DELLE SCRITTURE\n"
        self.revision=1
        self.writes=0
        self.fail=False
        self.lose_reply=False
        self.lose_write=False
    def request(self,method,body):
        if method=="GET":
            return {"documentId":"synthetic_doc","title":j.TITLE,"revisionId":str(self.revision),
                    "body":{"content":[{"endIndex":len(self.text)+1,"paragraph":{"elements":[{"textRun":{"content":self.text}}]}}]}}
        self.writes+=1
        if self.fail: raise RuntimeError("revision conflict")
        assert body["writeControl"]["requiredRevisionId"]==str(self.revision)
        if not self.lose_write:
            self.text+=body["requests"][0]["insertText"]["text"]
            self.revision+=1
        if self.lose_reply: raise TimeoutError("ambiguous response")
        return {}
    def store(self):
        return j.Journal("synthetic_doc","1-1","a"*40,self.request,mode="PROBE_SYNTHETIC")

class Tests(unittest.TestCase):
    def test_append_readback_chain(self):
        d=FakeDocs(); s=d.store(); row=sample()
        self.assertTrue(s(row))
        row["central"].update(backup=6,phase="backup_verified")
        self.assertTrue(s(row))
        self.assertEqual(s.chain(d.text),(2,s.previous))
        self.assertEqual(d.writes,2)
    def test_restart_cannot_append_without_reconciliation(self):
        d=FakeDocs();d.store()(sample())
        with self.assertRaisesRegex(ValueError,"unexpected_checkpoint_history"):d.store()(sample())
        self.assertEqual(d.writes,1)
    def test_conflict_or_lost_reply_never_retried(self):
        for attr in ("fail","lose_reply","lose_write"):
            d=FakeDocs();s=d.store();setattr(d,attr,True)
            with self.assertRaises(Exception):s(sample())
            with self.assertRaisesRegex(ValueError,"journal_requires_reconciliation"):s(sample())
            self.assertEqual(d.writes,1)
    def test_no_arbitrary_fields_or_private_source(self):
        d=FakeDocs(); row=sample();row["staff"]["source"]="not_allowed"
        with self.assertRaisesRegex(ValueError,"invalid_fields"):d.store()(row)
        self.assertEqual(d.writes,0)
    def test_tampering_detected(self):
        d=FakeDocs();s=d.store();s(sample())
        d.text=d.text.replace('"phase":"baseline"','"phase":"staged"',1)
        with self.assertRaisesRegex(ValueError,"checkpoint_chain_mismatch"):s(sample())
        self.assertEqual(d.writes,1)
    def test_adapter_blocks_mutation_if_durable_callback_fails(self):
        api=a.Api()
        adapter=api.adapter(True)
        d=FakeDocs();d.fail=True;adapter.journal_store=d.store()
        self.assertTrue(adapter.verify_gates(object()))
        with self.assertRaises(RuntimeError):adapter.checkpoint(sample())
        with self.assertRaisesRegex(ValueError,"mutation_without_checkpoint"):adapter.create_version("admin","pre-release backup")
        self.assertFalse(any(c[1]!="GET" for c in api.calls))

def probe():
    store=j.live_journal("34fbb99c2ac6844ba1bbf257ec9eb835938e417c",mode="PROBE_SYNTHETIC")
    # Same callback used by GoogleAdapter. No real project IDs, source, versions
    # or Apps Script requests. No staging, authorization or release implied.
    api=a.Api();adapter=api.adapter(True)
    adapter.journal_store=store
    adapter.verify_gates(object())
    row=sample()
    adapter.checkpoint(row)
    row["central"].update(backup=6,phase="backup_verified")
    adapter.checkpoint(row)
    assert store.seq==2 and api.calls==[]
    print("Two synthetic adapter checkpoints persisted and independently verified; no Apps Script access.",flush=True)

if __name__=="__main__":
    if sys.argv[1:]==["--probe"]:
        try:probe()
        except Exception as exc:
            code=getattr(exc,"code",None)
            print("Journal probe blocked:",type(exc).__name__,code if type(code) is int else "",flush=True)
            sys.exit(1)
    else:unittest.main(verbosity=2)
