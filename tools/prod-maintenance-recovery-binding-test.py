"""Offline recovery and single-attempt transport integration tests."""
import importlib.util
import io
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
import urllib.error

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    mod=importlib.util.module_from_spec(spec);sys.modules[name]=mod;spec.loader.exec_module(mod);return mod

q=load("recovery","prod-maintenance-recovery-binding.py")
r,b,j=q.r,q.b,q.j
h=load("single_http","prod-maintenance-single-http.py")
fmod=load("recovery_fixture","prod-maintenance-bootstrap-binding-test.py")

class Tests(unittest.TestCase):
    def setUp(self):
        self.f=fmod.Fixture()
        self.f.store.candidate=r.CANDIDATE;self.f.approval["candidate"]=r.CANDIDATE
        row=b.checkpoint_row("editor_attempt",self.f.initial,self.f.wanted,None)
        for p in (patch.object(b,"BASE_DIGEST",b.o.digest(self.f.base)),
                  patch.object(b,"PIN",self.f.pin),
                  patch.dict(b.e.TARGETS,{"central":self.f.pin}),
                  patch.dict(r.a.inventory.SPECS["PROD"],{"central":("marianna - ponte archivio prod",7,self.f.pin)}),
                  patch.object(r,"RESULT",row["candidate"]),
                  patch.object(r,"IDENTITY",tuple(row[k] for k in ("project","deployment","metadata"))),
                  patch.object(r,"PRIOR",self.f.approval["prior_digest"])):
            p.start();self.addCleanup(p.stop)
        self.f.add_approval()
        self.request="3"*32
    def budget(self):
        return r.Budget(clock=lambda:0,sleep=lambda _:None)
    def install(self):
        return r.install_reviewed(self.f.ids,self.f.tokens,self.f.store,self.f.request,http=self.f.http,budget=self.budget(),clock=lambda:self.f.now)
    def approve(self,state):
        row=b.checkpoint_row("editor_attempt",self.f.initial,self.f.wanted,None)
        last=q.m.entries(self.f.text)[-1]
        rec={"operation":"PROD_MAINTENANCE_RECOVER","candidate":r.CANDIDATE,"request":self.request,
             "install_run":last["run"],"install_digest":last["digest"],"state":state,
             "version":last["journal"]["central"]["release"],"issued":900,"expires":1900,
             **{k:row[k] for k in ("project","deployment","metadata","baseline")},"result":row["candidate"],
             "evidence":{k:{"verified":True,"reference":"fixture-reference"} for k in q.EVIDENCE}}
        self.f.text+=q.PREFIX+j.canonical(rec)+"\n"
    def recover(self):
        store=j.Journal("fixture-doc","124-1",r.CANDIDATE,self.f.docs,mode="RECOVERY")
        budget=self.budget()
        result=q.recover_reviewed(self.f.ids,self.f.tokens,store,self.request,http=self.f.http,budget=budget,clock=lambda:self.f.now)
        print("RECOVERY_REQUEST_COUNTS",budget.count,flush=True)
        return result
    def test_published_recovery(self):
        self.assertEqual(self.install(),8)
        self.approve("PUBLISHED_CANDIDATE")
        self.assertEqual(self.recover(),"RECOVERED")
        self.assertEqual(self.f.head,self.f.base)
        self.assertEqual(self.f.target["deploymentConfig"]["versionNumber"],7)
        self.assertEqual(self.f.versions[8],self.f.wanted)
        self.assertEqual(len(self.f.mutations),5)
        self.assertEqual(self.f.appends,7)
        with self.assertRaises(ValueError):self.recover()
        self.assertEqual(len(self.f.mutations),5)
    def test_editor_only_recovery(self):
        self.f.fail="editor"
        with self.assertRaises(TimeoutError):self.install()
        self.f.fail=None;self.approve("EDITOR_CANDIDATE")
        self.assertEqual(self.recover(),"RECOVERED")
        self.assertEqual(self.f.mutations,[("PUT","/content"),("PUT","/content")])
        self.assertEqual(self.f.head,self.f.base)
        self.assertEqual(self.f.appends,3)
    def test_recovery_requires_separate_clearance(self):
        self.install()
        with self.assertRaisesRegex(ValueError,"missing_recovery_clearance"):self.recover()
        self.assertEqual(len(self.f.mutations),3)
    def test_clearance_state_and_drift(self):
        self.install();self.approve("EDITOR_CANDIDATE")
        with self.assertRaisesRegex(ValueError,"recovery_clearance_mismatch"):self.recover()
        self.assertEqual(len(self.f.mutations),3)
        self.f.head["drift","SERVER_JS"]="unapproved"
        with self.assertRaisesRegex(ValueError,"recovery_state_not_confirmed"):self.recover()
        self.assertEqual(len(self.f.mutations),3)
    def test_ambiguous_recovery_append_never_replayed(self):
        self.install();self.approve("PUBLISHED_CANDIDATE");self.f.fail="journal"
        with self.assertRaises(TimeoutError):self.recover()
        self.assertEqual(len(self.f.mutations),3)
        self.assertEqual(self.f.appends,5)
        self.f.fail=None
        with self.assertRaises(ValueError):self.recover()
        self.assertEqual(len(self.f.mutations),3)

class TransportTests(unittest.TestCase):
    def test_single_attempt_429(self):
        class Opener:
            calls=0
            def open(self,req,timeout):
                self.calls+=1
                raise urllib.error.HTTPError(req.full_url,429,"quota",{},None)
        o=Opener()
        with self.assertRaises(urllib.error.HTTPError):
            h.once("GET","https://script.googleapis.com/v1/projects/fixture","token",None,opener=o)
        self.assertEqual(o.calls,1)
    def test_docs_pin_and_single_append(self):
        calls=[]
        def http(*args):calls.append(args);return {}
        d=h.docs_transport("fixture","token",http=http)
        d("GET",None);d("POST",{"writeControl":{"requiredRevisionId":"1"},"requests":[{"insertText":{"location":{"index":2},"text":"marker"}}]})
        self.assertEqual([x[1] for x in calls],["https://docs.googleapis.com/v1/documents/fixture","https://docs.googleapis.com/v1/documents/fixture:batchUpdate"])
        with self.assertRaises(ValueError):d("POST",{"writeControl":{},"requests":[]})
        self.assertEqual(len(calls),2)
    def test_reject_host_redirect_and_methods(self):
        for url in ("http://script.googleapis.com/v1/projects/x","https://other.invalid/v1/projects/x","https://docs.googleapis.com/v1/documents/x:batchUpdate"):
            with self.assertRaises(ValueError):h.once("GET",url,"token",None)
        with self.assertRaisesRegex(ValueError,"redirect_blocked"):h.NoRedirect().redirect_request()
    def test_success_response(self):
        url="https://script.googleapis.com/v1/projects/fixture"
        class Response(io.BytesIO):
            def geturl(self):return url
        class Opener:
            def open(self,req,timeout):
                assert req.full_url==url and req.get_method()=="GET"
                return Response(b'{"ok":true}')
        self.assertEqual(h.once("GET",url,"token",None,opener=Opener()),{"ok":True})
if __name__=="__main__":unittest.main(verbosity=2)
