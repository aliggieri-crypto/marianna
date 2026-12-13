"""Integrated command tests: fake Docs and four fake Apps Script projects."""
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

c=load("stage_command","promotion-stage-command.py")
j=load("journal_test_fixture","promotion-release-journal-test.py")
e=c.engine
KEY="1"*32
NOW=1800000000

class Fixture:
    def __init__(self):
        self.docs=j.FakeDocs()
        self.store=c.journal_module.Journal("synthetic_doc","100-1",c.CANDIDATE,self.docs.request,mode="STAGE")
        self.record={"candidate":c.CANDIDATE,"operation":"STAGE_ONLY","request":KEY,
            "issued":NOW-1,"expires":NOW+900,"approval":"synthetic_approval","backup_ref":"synthetic_backup",
            "evidence":{k:{"verified":True,"reference":"synthetic_"+k} for k in c.EVIDENCE}}
        self.now=NOW
        self.ids={r:"synthetic_"+r for r in e.ROLES}
        self.dids={r:"synthetic_deployment_"+r for r in e.ROLES}
        self.pins={r:e.offline.sha(self.dids[r]) for r in e.ROLES}
        self.specs=copy.deepcopy(c.inventory.SPECS)
        self.plan={"candidateSourceCommit":c.CANDIDATE,"projects":{}}
        self.sources={}
        self.initial={}
        self.editor={}
        self.versions={}
        self.calls=[]
        self.mutations=[]
        self.parent="synthetic_parent"
        self.fail=False
        for role in e.ROLES:
            title,ver,_=self.specs["PROD"][role]
            self.specs["PROD"][role]=(title,ver,self.pins[role])
            access,execute,advanced=e.offline.MANIFEST[role]
            manifest={"webapp":{"access":access,"executeAs":execute}}
            if advanced:manifest["dependencies"]={"enabledAdvancedServices":[{"serviceId":"sheets"}]}
            old={("appsscript","JSON"):json.dumps(manifest),("Code","SERVER_JS"):"old "+role}
            self.initial[role]=old
            self.editor[role]=copy.deepcopy(old)
            self.versions[role]={ver:copy.deepcopy(old)}
            self.plan["projects"][role]={"version":ver,"publishedCount":2,"proposedCount":2,
                "publishedDigest":e.offline.digest(old),"operations":[
                {"name":n,"type":t,"baselineSha256":e.offline.sha(e.offline.norm(s)),
                 "action":"preserve_exact" if t=="JSON" else "compare_and_replace_if_changed"}
                for (n,t),s in old.items()]}
            self.sources[(role,("Code","SERVER_JS"))]="new "+role
    def permit(self):
        self.docs.text+=c.PREFIX+json.dumps(self.record)+"\n"
    def target(self,r):
        return {"deploymentId":self.dids[r],"deploymentConfig":{"scriptId":self.ids[r],
            "versionNumber":self.plan["projects"][r]["version"],"description":"unchanged",
            "manifestFileName":"appsscript"},"entryPoints":[{"entryPointType":"WEB_APP",
                "webApp":{"url":"https://example.invalid"}}]}
    def doc(self,role,source):
        return {"scriptId":self.ids[role],"files":[{"name":n,"type":t,"source":v} for (n,t),v in source.items()]}
    def request(self,method,url,token,body):
        self.calls.append((method,url))
        parsed=urllib.parse.urlsplit(url)
        assert parsed.netloc=="script.googleapis.com"
        parts=parsed.path.split("/")
        role=next(r for r in self.ids if self.ids[r]==parts[3])
        suffix="/".join(parts[4:])
        if method=="GET":
            if not suffix:return {"scriptId":self.ids[role],"title":self.specs["PROD"][role][0],"parentId":self.parent}
            if suffix=="deployments":return {"deployments":[self.target(role)]}
            if suffix.startswith("deployments/"):return self.target(role)
            if suffix=="versions":return {"versions":[{"scriptId":self.ids[role],"versionNumber":v} for v in self.versions[role]]}
            if suffix=="content":
                q=urllib.parse.parse_qs(parsed.query)
                source=self.versions[role][int(q["versionNumber"][0])] if q else self.editor[role]
                return self.doc(role,source)
        if method=="POST" and suffix=="versions":
            assert token=="write"
            self.mutations.append((role,"version"))
            v=max(self.versions[role])+1
            self.versions[role][v]=copy.deepcopy(self.editor[role])
            if self.fail:raise TimeoutError("synthetic ambiguous version")
            return {"scriptId":self.ids[role],"versionNumber":v}
        if method=="PUT" and suffix=="content":
            assert token=="write"
            self.mutations.append((role,"editor"))
            self.editor[role]={(f["name"],f["type"]):f["source"] for f in body["files"]}
            return self.doc(role,self.editor[role])
        raise AssertionError("unexpected synthetic request")
    def run(self):
        with patch.object(c.inventory,"SPECS",self.specs),patch.object(e,"TARGETS",self.pins),patch.object(c.inventory,"STAFF_PROD_PARENT",e.offline.sha(self.parent)):
            return c.run_stage(self.plan,self.sources,self.ids,("read","write","deploy"),self.store,KEY,
                               request=self.request,clock=lambda:self.now,sleep=lambda _:None)

class Tests(unittest.TestCase):
    def test_missing_or_false_evidence_prevents_any_script_request(self):
        for evidence in c.EVIDENCE:
            f=Fixture()
            f.record["evidence"][evidence]["verified"]=False
            f.permit()
            with self.assertRaisesRegex(ValueError,"evidence_not_verified"):f.run()
            self.assertEqual(f.calls,[])
        f=Fixture()
        with self.assertRaisesRegex(ValueError,"missing_or_ambiguous_clearance"):f.run()
        self.assertEqual(f.calls,[])
    def test_expired_wrong_request_and_wrong_candidate_block(self):
        for k,v in (("expires",NOW),("request","2"*32),("candidate","f"*40)):
            f=Fixture();f.record[k]=v;f.permit()
            with self.assertRaises(ValueError):f.run()
            self.assertEqual(f.calls,[])
    def test_integrated_staging_restores_every_editor(self):
        f=Fixture();f.permit()
        result=f.run()
        self.assertEqual(result["status"],"STAGED_AWAITING_PUBLICATION_APPROVAL")
        self.assertEqual(f.editor,f.initial)
        self.assertEqual(len(f.mutations),16)
        self.assertFalse(any(m!="GET" and "/deployments" in u for m,u in f.calls))
        self.assertEqual(f.store.chain(f.docs.text),(f.store.seq,f.store.previous))
        for role,row in result["journal"].items():
            self.assertEqual(f.versions[role][row["backup"]],f.initial[role])
            self.assertEqual(f.versions[role][row["release"]][("Code","SERVER_JS")],"new "+role)
            self.assertEqual(row["phase"],"staged")
    def test_previous_real_attempt_blocks_new_run(self):
        f=Fixture();f.permit()
        old=c.journal_module.Journal("synthetic_doc","99-1",c.CANDIDATE,f.docs.request,mode="STAGE")
        old(j.sample())
        with self.assertRaisesRegex(ValueError,"previous_stage_requires_reconciliation"):f.run()
        self.assertEqual(f.calls,[])
    def reconciled_fixture(self):
        f=Fixture()
        oldrecord=copy.deepcopy(f.record)
        oldrecord.update(request="3"*32,issued=NOW-2000,expires=NOW-1900)
        f.docs.text+=c.PREFIX+json.dumps(oldrecord)+"\n"
        old=c.journal_module.Journal("synthetic_doc",c.RECON_RUN,c.CANDIDATE,f.docs.request,mode="STAGE")
        row=j.sample()
        for v in row.values():v.update(backup=None,release=None,phase="baseline")
        old(row)
        row["central"]["phase"]="backup_attempt"
        old(row)
        f.permit()
        recon={"candidate":c.CANDIDATE,"previous_run":c.RECON_RUN,"previous_digest":old.previous,
               "previous_request":oldrecord["request"],"new_request":KEY,"metadata_run":c.RECON_METADATA_RUN,
               "result":"NO_NATIVE_VERSION_OR_EDITOR_MUTATION"}
        f.docs.text+=c.RECON_PREFIX+json.dumps(recon)+"\n"
        return f
    def test_reconciled_backup_only_stop_allows_fresh_stage(self):
        f=self.reconciled_fixture()
        self.assertEqual(f.run()["status"],"STAGED_AWAITING_PUBLICATION_APPROVAL")
        self.assertEqual(f.editor,f.initial)
        self.assertEqual(len(f.mutations),16)
        self.assertEqual(sum(m=="GET" and u.endswith("/versions") for m,u in f.calls),4)
    def test_reconciled_stop_rejects_native_version_drift(self):
        f=self.reconciled_fixture()
        f.versions["central"][99]=copy.deepcopy(f.initial["central"])
        with self.assertRaisesRegex(ValueError,"native_version_changed_since_reconciliation"):f.run()
        self.assertEqual(f.mutations,[])
        self.assertEqual(f.store.seq,0)
    def test_reconciliation_requires_valid_exact_prior_chain(self):
        f=self.reconciled_fixture()
        f.docs.text=f.docs.text.replace(c.RECON_METADATA_RUN,"123456789")
        with self.assertRaisesRegex(ValueError,"reconciliation_scope_mismatch"):f.run()
        self.assertEqual(f.calls,[])
        f=self.reconciled_fixture()
        f.docs.text=f.docs.text.replace('"phase":"backup_attempt"','"phase":"editor_attempt"')
        with self.assertRaises(ValueError):f.run()
        self.assertEqual(f.calls,[])
    def test_failed_checkpoint_or_uncertain_version_stops(self):
        f=Fixture();f.permit();f.docs.fail=True
        with self.assertRaisesRegex(ValueError,"stage_stopped_reconcile"):f.run()
        self.assertEqual(f.mutations,[])
        f=Fixture();f.permit();f.fail=True
        with self.assertRaisesRegex(ValueError,"stage_stopped_reconcile"):f.run()
        self.assertEqual(f.mutations,[("central","version")])
        self.assertEqual(f.editor,f.initial)
    def test_clearance_change_stops_gate(self):
        f=Fixture();f.permit()
        check=c.Clearance(f.store,KEY,clock=lambda:f.now)
        gates=check.begin()
        self.assertTrue(check.check(gates))
        f.docs.text=f.docs.text.replace("synthetic_approval","changed_approval")
        self.assertFalse(check.check(gates))

if __name__=="__main__":unittest.main(verbosity=2)
