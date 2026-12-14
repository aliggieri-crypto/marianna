import copy
import importlib.util
from pathlib import Path
import unittest

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

j=load("journal","test-release-journal.py")
fmod=load("integration_fixture","test-release-maintenance-integration-test.py")
REQ=fmod.mf.REQ
CAND="f"*40

class Document:
    def __init__(self):
        self.text=j.HEADER+"\n"
        self.revision=1
        self.title=j.TITLE
        self.posts=0
        self.fail=None
    def request(self,method,body):
        if method=="GET":
            return {"documentId":"synthetic","title":self.title,"revisionId":str(self.revision),
                "body":{"content":[{"endIndex":len(self.text)+1,"paragraph":{"elements":[{"textRun":{"content":self.text}}]}}]}}
        self.posts+=1
        if self.fail=="conflict":self.revision+=1
        if body["writeControl"]["requiredRevisionId"]!=str(self.revision):raise ValueError("revision_conflict")
        insert=body["requests"][0]["insertText"]
        assert insert["location"]["index"]==len(self.text)
        if self.fail!="discard":self.text+=insert["text"]
        self.revision+=1
        if self.fail=="timeout":raise TimeoutError("ambiguous")

def store_fixture():
    d=Document()
    s=j.TestJournal("synthetic",REQ,CAND,d.request)
    rows={r:{"backup":1,"release":2,"phase":"published_verified","project":j.digest(r+"project"),
             "deployment":j.digest(r+"deployment"),"metadata":j.digest({})} for r in j.ROLES}
    entry={"request":REQ,"expires":12345,"sequence":1,"phase":"pause_attempt","journal":rows}
    return d,s,entry

class Tests(unittest.TestCase):
    def test_append_and_fresh_reader(self):
        d,s,e=store_fixture()
        self.assertIsNone(s.read());self.assertTrue(s.append(e))
        self.assertEqual(j.TestJournal("synthetic",REQ,CAND,d.request).read(),e)
        e2=copy.deepcopy(e);e2.update(sequence=2,phase="paused_verified")
        self.assertTrue(s.append(e2));self.assertEqual(s.read(),e2);self.assertEqual(d.posts,2)
    def test_concurrent_revision_conflict(self):
        d,s,e=store_fixture();d.fail="conflict"
        with self.assertRaisesRegex(ValueError,"revision_conflict"):s.append(e)
        with self.assertRaisesRegex(ValueError,"reconciliation"):s.append(e)
        self.assertEqual(d.posts,1)
    def test_uncertain_append_is_readable_not_retried(self):
        d,s,e=store_fixture();d.fail="timeout"
        with self.assertRaises(TimeoutError):s.append(e)
        self.assertEqual(s.read(),e)
        with self.assertRaisesRegex(ValueError,"reconciliation"):s.append(e)
        self.assertEqual(d.posts,1)
    def test_missing_readback(self):
        d,s,e=store_fixture();d.fail="discard"
        with self.assertRaisesRegex(ValueError,"readback"):s.append(e)
        self.assertIsNone(s.read());self.assertEqual(d.posts,1)
    def test_wrong_document_and_request(self):
        d,s,e=store_fixture();d.title="Other"
        with self.assertRaisesRegex(ValueError,"wrong_test_journal"):s.append(e)
        self.assertEqual(d.posts,0)
        d,s,e=store_fixture();s.append(e)
        with self.assertRaises(ValueError):j.TestJournal("synthetic","e"*32,CAND,d.request).read()
    def test_tampering(self):
        d,s,e=store_fixture();s.append(e)
        d.text=d.text.replace("pause_attempt","resume_attempt")
        with self.assertRaisesRegex(ValueError,"journal_chain"):s.read()
    def test_invalid_transition(self):
        d,s,e=store_fixture();e["phase"]="resume_attempt"
        with self.assertRaisesRegex(ValueError,"first_checkpoint"):s.append(e)
        self.assertEqual(d.posts,0)
    def test_integrated_release_document_protocol(self):
        f=fmod.Fixture()
        d=Document();s=j.TestJournal("synthetic",REQ,CAND,d.request)
        # Reuse the already-tested adapter fixture and extend its observations
        # to the four required roles. Only admin is in the approved patch.
        for r in sorted(j.ROLES):
            if r!="admin":
                f.initial[r]=copy.deepcopy(f.initial["admin"])
                f.actual[r]=copy.deepcopy(f.actual["admin"])
                f.updated[r]=copy.deepcopy(f.initial[r].published)
                f.rows[r]=copy.deepcopy(f.rows["admin"])
            for state in (f.initial[r],f.actual[r]):
                state.project_fingerprint=j.digest(r+"project")
                state.deployment_fingerprint=j.digest(r+"deployment")
            f.rows[r].update(project=f.initial[r].project_fingerprint,
                deployment=f.initial[r].deployment_fingerprint,metadata=j.digest({}))
        f.order=["central","admin","personal","staff"]
        def run():
            return fmod.i.integrate(core=fmod.c,maintenance=fmod.m,controller=f.f.controller,
                request=REQ,expires=f.f.expiry,adapter_factory=f.factory,
                initial=f.initial,updated=f.updated,approved={"admin":{("Code","SERVER_JS")}},
                order=f.order,rows=f.rows,gates=object(),metadata_digest=lambda _:j.digest({}),
                verify_authorization=lambda:True,verify_guard_compatibility=lambda:True,
                store=s.append,read_store=s.read,verify_live=lambda:True,clock=lambda:f.f.now,sleep=f.f.sleep)
        run()
        self.assertEqual(f.mutations,["editor","version","pointer"])
        self.assertEqual(s.read()["phase"],"resumed_verified")
        self.assertEqual(f.f.calls.count("resume"),1)
        self.assertEqual(d.posts,11)

if __name__=="__main__":unittest.main(verbosity=2)
