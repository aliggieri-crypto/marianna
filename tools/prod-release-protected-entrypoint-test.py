"""Synthetic protected launcher, exact plan and read-only recovery tests."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    mod=importlib.util.module_from_spec(spec);sys.modules[name]=mod;spec.loader.exec_module(mod);return mod

p=load("release_entry_test","prod-release-protected-entrypoint.py")
fmod=load("release_entry_fixture","prod-release-bound-transport-test.py")
NOW=fmod.NOW
CANDIDATE=fmod.CANDIDATE
EXECUTOR="e"*40

class Tests(unittest.TestCase):
    def setUp(self):
        self.f=fmod.Fixture()
        self.tokens=[]
        for mod in (fmod.b,p.b):
            for x in (patch.object(mod.a.inventory,"SPECS",self.f.specs),patch.object(mod.a.inventory,"STAFF_PROD_PARENT",mod.a.inventory.hashtext("synthetic_parent"))):
                x.start();self.addCleanup(x.stop)
        self.f.prepare()
        central=self.f.initial["central"]
        for x in (patch.object(p.b.i,"GUARD_DIGEST",p.b.i.source_digest(central.published)),
                  patch.object(p.b.i,"GUARD_IDENTITY",(central.project_fingerprint,central.deployment_fingerprint,p.b.metadata_digest(central.deployment_metadata))),
                  patch.object(p.b,"verify_prior",return_value=copy.deepcopy(self.f.prior)),
                  patch.object(p.s,"url_for",return_value="https://example.invalid/synthetic")):
            x.start();self.addCleanup(x.stop)
        self.plan={"operation":"PROD_INCREMENTAL_PUBLISH","request":fmod.REQ,"candidate":CANDIDATE,
                   "executor":EXECUTOR,"issued":NOW-1,"expires":fmod.EXPIRY,
                   "patches":{"admin":[{"name":"Codice","type":"SERVER_JS",
                       "path":"promotion-candidate/admin/AdminTest.gs","sha256":p.b.a.inventory.hashtext("new")}]}}
        self.env={"GITHUB_ACTIONS":"true","GITHUB_REPOSITORY":"aliggieri-crypto/marianna",
                  "GITHUB_REF":"refs/heads/prod","GITHUB_RUN_ATTEMPT":"1","GITHUB_EVENT_NAME":"push",
                  "GITHUB_WORKFLOW_REF":p.WORKFLOW,"REVIEWED_EXECUTOR_SHA":EXECUTOR,"GITHUB_RUN_ID":"10001",
                  "JOURNAL_DOC_ID":"synthetic_doc","MAINT_KEY":"a"*64,
                  **{"ID_"+r.upper():v for r,v in self.f.ids.items()}}
    def permit(self,launch=True):
        self.f.permit()
        if launch:
            row={k:self.plan[k] for k in ("operation","request","candidate","executor","issued","expires")}
            row["plan_digest"]=p.b.i.digest(self.plan)
            self.f.doc+=p.LAUNCH+json.dumps(row)+"\n"
    def http(self,method,url,token,body):
        if urlsplit(url).netloc=="docs.googleapis.com":
            self.assertEqual(token,"docs")
            return self.f.docs(method,body)
        return self.f.http(method,url,token,body)
    def refresh(self,env,key,scope):
        self.tokens.append(key)
        return {"READ_TOKEN":"read","WRITE_TOKEN":"write","DEPLOY_TOKEN":"deploy"}[key]
    def service(self,env):
        self.tokens.append("DOCS")
        return "docs"
    def run_entry(self,**kwargs):
        options=dict(enabled=True,verify_live=lambda *_:True,head=lambda:EXECUTOR,
                     refresh=self.refresh,service=self.service,http=self.http,
                     source_reader=lambda *_:"new",controller_factory=lambda *_:self.f,
                     clock=lambda:NOW,sleep=lambda _:None)
        options.update(kwargs)
        return p.execute(self.env,json.dumps(self.plan),**options)
    def actual(self):
        out=copy.deepcopy(self.f.initial)
        for k in out:
            out[k]=p.b.a.engine.Snapshot(out[k].project_fingerprint,out[k].deployment_fingerprint,self.f.active[k],
                    copy.deepcopy(self.f.native[k][self.f.active[k]]),copy.deepcopy(self.f.editor[k]),out[k].deployment_metadata)
        return out
    def test_complete_protected_binding(self):
        self.permit()
        result=self.run_entry()
        self.assertEqual(result["status"],"RELEASE_VERIFIED_NOTIFICATIONS_RUNNING")
        self.assertEqual(self.tokens,["DOCS","READ_TOKEN","DEPLOY_TOKEN","WRITE_TOKEN"])
        self.assertEqual(self.f.commands,["pause","resume"])
        self.assertEqual(len(self.f.writes()),3)
        self.assertLessEqual(result["api_counts"]["script_get"],186)
        chain=p.recovery_chain(self.f.doc,self.f.binding)
        self.assertEqual(len(chain),11)
        self.assertEqual(p.classify_recovery(chain=chain,binding=self.f.binding,status=self.f.status(),
                actual=self.actual(),initial=self.f.initial,updated=self.f.updated),"COMPLETED_OBSERVED")
        print("PROTECTED_SYNTHETIC_API_COUNTS",result["api_counts"],flush=True)
    def test_disabled_or_wrong_context_no_tokens(self):
        with self.assertRaisesRegex(ValueError,"live_entrypoint_disabled"):self.run_entry(enabled=False)
        self.env["GITHUB_REF"]="refs/heads/dev-ottimizzazione"
        with self.assertRaisesRegex(ValueError,"wrong_execution_context"):self.run_entry()
        self.assertEqual(self.tokens,[])
    def test_no_default_live_verifier(self):
        with self.assertRaisesRegex(ValueError,"independent_live_verifier_required"):self.run_entry(verify_live=None)
        self.assertEqual(self.tokens,[])
    def test_missing_launch_no_script_credentials(self):
        self.permit(launch=False)
        with self.assertRaisesRegex(ValueError,"missing_or_mismatched_private_launch"):self.run_entry()
        self.assertEqual(self.tokens,["DOCS"])
        self.assertEqual(self.f.writes(),[])
    def test_candidate_changed_before_write_scope(self):
        self.permit()
        with self.assertRaisesRegex(ValueError,"candidate_source_digest_mismatch"):self.run_entry(source_reader=lambda *_:"different")
        self.assertNotIn("WRITE_TOKEN",self.tokens)
        self.assertEqual(self.f.commands,[])
    def test_forbidden_path_and_bridge(self):
        plan=copy.deepcopy(self.plan);plan["patches"]["admin"][0]["path"]="promotion-candidate/staff/Prestazioni.gs"
        with self.assertRaisesRegex(ValueError,"patch_path_or_unit_mismatch"):p.parse_plan(json.dumps(plan),clock=lambda:NOW)
        plan=copy.deepcopy(self.plan);plan["patches"]["central"]=plan["patches"].pop("admin")
        with self.assertRaisesRegex(ValueError,"invalid_patch_scope"):p.parse_plan(json.dumps(plan),clock=lambda:NOW)
    def test_uncertain_pointer_read_only_classification(self):
        self.permit();self.f.fail="pointer"
        with self.assertRaises(TimeoutError):self.run_entry()
        self.assertEqual(self.f.commands,["pause"])
        chain=p.recovery_chain(self.f.doc,self.f.binding)
        self.assertEqual(chain[-1]["journal"]["admin"]["phase"],"pointer_attempt")
        self.assertEqual(p.classify_recovery(chain=chain,binding=self.f.binding,status=self.f.status(),
                actual=self.actual(),initial=self.f.initial,updated=self.f.updated),"RECONCILED_REQUIRES_EXPLICIT_RECOVERY")
        state=self.f.status();state["request"]="f"*32
        self.assertEqual(p.classify_recovery(chain=chain,binding=self.f.binding,status=state,
                actual=self.actual(),initial=self.f.initial,updated=self.f.updated),"FOREIGN_PAUSE_STOP")
        actual=self.actual();actual["staff"].editor[("Codice","SERVER_JS")]="drift"
        self.assertEqual(p.classify_recovery(chain=chain,binding=self.f.binding,status=self.f.status(),
                actual=actual,initial=self.f.initial,updated=self.f.updated),"UNAPPROVED_ROLE_CHANGED_STOP")
        self.assertEqual(len(self.f.writes()),3)
    def test_checkpoint_tamper_detected(self):
        self.permit();self.run_entry()
        text=self.f.doc.replace('"phase":"pause_attempt"','"phase":"resume_attempt"',1)
        with self.assertRaisesRegex(ValueError,"checkpoint_chain_mismatch"):
            p.recovery_chain(text,self.f.binding)

if __name__=="__main__":unittest.main(verbosity=2)
