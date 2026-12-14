"""Offline composition tests; no credentials or network."""
import importlib.util
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    mod=importlib.util.module_from_spec(spec);sys.modules[spec.name]=mod;spec.loader.exec_module(mod);return mod

e=load("entry","prod-maintenance-protected-entrypoint.py")
r,b,j=e.r,e.r.b,e.j
fmod=load("entry_fixture","prod-maintenance-bootstrap-binding-test.py")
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
        self.sha="a"*40
        self.env={"GITHUB_ACTIONS":"true","GITHUB_REF":"refs/heads/prod","GITHUB_RUN_ATTEMPT":"1",
                  "GITHUB_REPOSITORY":"aliggieri-crypto/marianna","GITHUB_RUN_ID":"123",
                  "REVIEWED_EXECUTOR_SHA":self.sha,"JOURNAL_DOC_ID":"fixture-doc",
                  "GITHUB_EVENT_NAME":"push","GITHUB_WORKFLOW_REF":"aliggieri-crypto/marianna/.github/workflows/marianna-prod-maintenance-install.yml@refs/heads/prod"}
        self.env.update({"ID_"+k.upper():v for k,v in self.f.ids.items()})
        self.auth=[];self.calls=[];self.now=1000
    def refresh(self,env,key,scope):
        self.auth.append((key,scope))
        return {"READ_TOKEN":"read-fixture","WRITE_TOKEN":"write-fixture","DEPLOY_TOKEN":"deployment-fixture"}[key]
    def service(self,env):
        self.auth.append("docs");return "docs-fixture"
    def http(self,method,url,token,body):
        self.calls.append((method,url))
        if url.startswith("https://docs.googleapis.com/"):
            return self.f.docs(method,body)
        return self.f.http(method,url,token,body)
    def launch(self,op="install",request=None,expires=1900):
        self.f.text+=e.LAUNCH_PREFIX+j.canonical({"operation":op,"request":request or self.f.request,
          "executor":self.sha,"candidate":r.CANDIDATE,"result":r.RESULT,"issued":900,"expires":expires})+"\n"
    def execute(self,op="install",request=None,enabled=True,http=None):
        return e.execute(self.env,[op,request or self.f.request],enabled=enabled,head=lambda:self.sha,
           refresh_fn=self.refresh,service_fn=self.service,http=http or self.http,clock=lambda:self.now,
           budget=r.Budget(clock=lambda:0,sleep=lambda _:None))
    def test_disabled_and_wrong_context_no_auth(self):
        for enabled,change in ((False,{}),(True,{"GITHUB_REF":"refs/heads/dev-ottimizzazione"}),(True,{"GITHUB_RUN_ATTEMPT":"2"}),(True,{"REVIEWED_EXECUTOR_SHA":"b"*40}),(True,{"GITHUB_EVENT_NAME":"workflow_dispatch"}),(True,{"GITHUB_WORKFLOW_REF":"wrong"})):
            with patch.dict(self.env,change):
                with self.assertRaises(ValueError):self.execute(enabled=enabled)
        self.assertEqual(self.auth,[]);self.assertEqual(self.calls,[])
        self.assertTrue(e.LIVE_ENABLED)
    def test_no_launch_no_write_token(self):
        self.f.add_approval()
        with self.assertRaisesRegex(ValueError,"missing_or_ambiguous_launch"):self.execute()
        self.assertEqual(self.auth,["docs"]);self.assertEqual(len(self.calls),1)
    def test_expired_or_missing_operation_approval(self):
        self.launch()
        with self.assertRaisesRegex(ValueError,"missing_operation_clearance"):self.execute()
        self.f.add_approval();self.now=1901
        with self.assertRaisesRegex(ValueError,"launch_expired"):self.execute()
        self.assertEqual(self.auth,["docs","docs"])
    def test_full_install_and_recovery(self):
        self.f.add_approval();self.launch()
        self.assertEqual(self.execute(),8)
        self.assertEqual(len(self.f.mutations),3)
        row=b.checkpoint_row("editor_attempt",self.f.initial,self.f.wanted,None)
        last=r.m.entries(self.f.text)[-1];request="3"*32
        rec={"operation":"PROD_MAINTENANCE_RECOVER","candidate":r.CANDIDATE,"request":request,
             "install_run":last["run"],"install_digest":last["digest"],"state":"PUBLISHED_CANDIDATE",
             "version":8,"issued":900,"expires":1900,**{k:row[k] for k in ("project","deployment","metadata","baseline")},
             "result":row["candidate"],"evidence":{k:{"verified":True,"reference":"fixture-reference"} for k in e.q.EVIDENCE}}
        self.f.text+=e.q.PREFIX+j.canonical(rec)+"\n";self.launch("recover",request)
        self.env["GITHUB_RUN_ID"]="124"
        self.assertEqual(self.execute("recover",request),"RECOVERED")
        self.assertEqual(self.f.head,self.f.base);self.assertEqual(self.f.target["deploymentConfig"]["versionNumber"],7)
        self.assertEqual(len(self.f.mutations),5)
    def test_launch_changed_before_mutation(self):
        self.f.add_approval();self.launch()
        first=True
        def http(method,url,token,body):
            nonlocal first
            result=self.http(method,url,token,body)
            if first:
                first=False
                self.f.text=self.f.text.replace('"executor":"'+self.sha+'"','"executor":"'+"b"*40+'"')
            return result
        with self.assertRaisesRegex(ValueError,"launch_scope_mismatch"):self.execute(http=http)
        self.assertEqual(self.f.mutations,[]);self.assertEqual(self.f.appends,0)
    def test_scope_and_service_identity(self):
        env={"CLIENT_ID":"fixture","CLIENT_SECRET":"fixture","READ_TOKEN":"fixture"}
        with self.assertRaisesRegex(ValueError,"scope_mismatch"):
            e.refresh(env,"READ_TOKEN",e.READ_SCOPE,post=lambda _:{"scope":e.WRITE_SCOPE,"access_token":"fixture"})
        self.assertEqual(e.refresh(env,"READ_TOKEN",e.READ_SCOPE,post=lambda _:{"scope":e.READ_SCOPE,"access_token":"fixture"}),"fixture")
        env["JOURNAL_CREDENTIALS"]=json.dumps({"type":"service_account","client_email":"wrong","token_uri":e.TOKEN_URL})
        with self.assertRaisesRegex(ValueError,"invalid_service_identity"):e.service_token(env)
        env["JOURNAL_CREDENTIALS"]=json.dumps({"type":"service_account","client_email":e.SERVICE,"token_uri":e.TOKEN_URL,"private_key":"fixture"})
        self.assertEqual(e.service_token(env,signer=lambda *_:b"fixture-signature",post=lambda _:{"access_token":"fixture"}),"fixture")
if __name__=="__main__":unittest.main(verbosity=2)
