"""Synthetic publication rehearsal, including fail-closed authorization checks."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
import urllib.parse

def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(filename))
    module=importlib.util.module_from_spec(spec)
    sys.modules[name]=module
    spec.loader.exec_module(module)
    return module

p=load("publish_command","promotion-publish-command.py")
fmod=load("stage_fixture","promotion-stage-command-test.py")
KEY="9"*32
NOW=fmod.NOW

class Fixture:
    def __init__(self):
        f=self.f=fmod.Fixture()
        f.store.run_key=p.STAGE_RUN
        f.permit()
        self.staged=f.run()["journal"]
        assert f.store.seq==25
        old=copy.deepcopy(f.record)
        old.update(request="3"*32,issued=NOW-2000,expires=NOW-1900)
        f.docs.text+=p.s.PREFIX+json.dumps(old)+"\n"
        self.store=p.s.journal_module.Journal("synthetic_doc","999-1",p.CANDIDATE,f.docs.request,mode="PUBLISH")
        self.record={"candidate":p.CANDIDATE,"operation":"PUBLISH","request":KEY,"issued":NOW-1,
            "expires":NOW+900,"approval":"synthetic_publish_approval","backup_ref":"synthetic_backup",
            "stage_run":p.STAGE_RUN,"stage_digest":f.store.previous,
            "evidence":{k:{"verified":True,"reference":"synthetic_"+k} for k in p.EVIDENCE}}
        self.active={r:f.plan["projects"][r]["version"] for r in p.engine.ROLES}
        original=f.target
        def target(role):
            obj=original(role)
            obj["deploymentConfig"]["versionNumber"]=self.active[role]
            return obj
        f.target=target
        f.calls.clear();f.mutations.clear()
        self.fail=False
    def permit(self):
        self.f.docs.text+=p.PREFIX+json.dumps(self.record)+"\n"
    def request(self,method,url,token,body):
        parsed=urllib.parse.urlsplit(url)
        if method=="PUT" and "/deployments/" in parsed.path:
            f=self.f
            assert token=="deploy"
            role=next(r for r in f.ids if f.ids[r]==parsed.path.split("/")[3])
            f.calls.append((method,url));f.mutations.append((role,"pointer"))
            self.active[role]=body["deploymentConfig"]["versionNumber"]
            if self.fail:raise TimeoutError("synthetic ambiguous pointer")
            return f.target(role)
        return self.f.request(method,url,token,body)
    def run(self):
        f=self.f
        with patch.object(p.s.inventory,"SPECS",f.specs),patch.object(p.engine,"TARGETS",f.pins),patch.object(p.s.inventory,"STAFF_PROD_PARENT",p.engine.offline.sha(f.parent)):
            return p.run_publication(f.plan,f.sources,f.ids,("read","write","deploy"),self.store,KEY,
                                     request=self.request,clock=lambda:NOW,sleep=lambda _:None)

class Tests(unittest.TestCase):
    def test_exact_staged_versions_publish_in_order(self):
        x=Fixture();x.permit()
        result=x.run()
        self.assertEqual(result["status"],"PUBLISHED_AWAITING_LIVE_CHECKS")
        self.assertEqual(x.active,{r:v[1] for r,v in p.STAGED_VERSIONS.items()})
        self.assertEqual(x.f.mutations,[(r,a) for r in p.engine.ROLES for a in ("editor","pointer")])
        self.assertEqual(x.store.seq,12)
        self.assertFalse(any(m=="POST" for m,u in x.f.calls))
    def test_missing_or_unverified_oauth_schema_and_approval(self):
        x=Fixture()
        with self.assertRaisesRegex(ValueError,"missing_or_ambiguous_publication_clearance"):x.run()
        self.assertEqual(x.f.calls,[])
        for name in p.EVIDENCE:
            x=Fixture();x.record["evidence"][name]["verified"]=False;x.permit()
            with self.assertRaisesRegex(ValueError,"publication_evidence_not_verified"):x.run()
            self.assertEqual(x.f.calls,[])
        x=Fixture();x.record["approval"]=x.f.record["approval"];x.permit()
        with self.assertRaisesRegex(ValueError,"separate_publication_approval_missing"):x.run()
        self.assertEqual(x.f.calls,[])
    def test_stage_chain_and_candidate_drift_rejected(self):
        x=Fixture();x.record["stage_digest"]="0"*64;x.permit()
        with self.assertRaisesRegex(ValueError,"stage_chain_mismatch"):x.run()
        self.assertEqual(x.f.calls,[])
        x=Fixture();x.permit()
        x.f.versions["staff"][5][("Code","SERVER_JS")]="drift"
        with self.assertRaisesRegex(ValueError,"staged_version_drift"):x.run()
        self.assertEqual(x.f.mutations,[])
    def test_uncertain_pointer_stops_without_retry(self):
        x=Fixture();x.permit();x.fail=True
        with self.assertRaisesRegex(ValueError,"publication_stopped_reconcile"):x.run()
        self.assertEqual(x.f.mutations,[("central","editor"),("central","pointer")])
        self.assertEqual(x.store.seq,2)
    def test_reconciled_zero_checkpoint_attempt(self):
        x=Fixture()
        old=copy.deepcopy(x.record)
        old.update(request="8"*32,issued=NOW-2000,expires=NOW-1900)
        x.f.docs.text+=p.PREFIX+json.dumps(old)+"\n"
        x.permit()
        with self.assertRaisesRegex(ValueError,"publication_reconciliation_required"):x.run()
        self.assertEqual(x.f.calls,[])
        recon={"candidate":p.CANDIDATE,"previous_run":p.PRIOR_RUN,
               "metadata_run":p.RECON_RUN,"previous_request":old["request"],
               "new_request":KEY,"result":"ZERO_CHECKPOINTS_ACTIVE_VERSIONS_UNCHANGED"}
        x.f.docs.text+=p.RECON_PREFIX+json.dumps(recon)+"\n"
        self.assertEqual(x.run()["status"],"PUBLISHED_AWAITING_LIVE_CHECKS")
    def test_reconciled_attempt_with_checkpoint_blocked(self):
        x=Fixture()
        old=copy.deepcopy(x.record)
        old.update(request="8"*32,issued=NOW-2000,expires=NOW-1900)
        x.f.docs.text+=p.PREFIX+json.dumps(old)+"\n"
        x.permit()
        recon={"candidate":p.CANDIDATE,"previous_run":p.PRIOR_RUN,
               "metadata_run":p.RECON_RUN,"previous_request":old["request"],
               "new_request":KEY,"result":"ZERO_CHECKPOINTS_ACTIVE_VERSIONS_UNCHANGED"}
        x.f.docs.text+=p.RECON_PREFIX+json.dumps(recon)+"\n"
        prior=p.s.journal_module.Journal("synthetic_doc",p.PRIOR_RUN,p.CANDIDATE,x.f.docs.request,mode="PUBLISH")
        prior(x.staged)
        with self.assertRaisesRegex(ValueError,"previous_publication_requires_reconciliation"):x.run()
        self.assertEqual(x.f.calls,[])
    def test_transport_refuses_other_target_version_and_new_versions(self):
        x=Fixture();f=x.f
        targets={r:{"deployment":f.pins[r],"version":v[1]} for r,v in p.STAGED_VERSIONS.items()}
        calls=[]
        t=p.t.PublishTransport(f.ids,("read","write","deploy"),targets,operation="PUBLISH",write_gate=lambda r,a:False,request=lambda *args:calls.append(args))
        base=p.t.stage.BASE+f.ids["central"]
        url=base+"/deployments/"+f.dids["central"]
        cfg={"scriptId":f.ids["central"],"manifestFileName":"appsscript","versionNumber":7}
        for method,path,body in (("PUT",url,{"deploymentConfig":cfg}),("PUT",url,{"deploymentConfig":dict(cfg,versionNumber=5)}),("PUT",base+"/deployments/foreign",{"deploymentConfig":cfg}),("POST",base+"/versions",{"description":"Marianna coordinated reviewed candidate"})):
            with self.assertRaises(ValueError):t("deployment" if "/deployments/" in path else "project",method,path,body)
        self.assertEqual(calls,[])

if __name__=="__main__":unittest.main(verbosity=2)
