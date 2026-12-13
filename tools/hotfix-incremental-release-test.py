"""Synthetic integration: exact old native versions and private journal, no Google access."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(filename))
    module=importlib.util.module_from_spec(spec)
    sys.modules[name]=module
    spec.loader.exec_module(module)
    return module

h=load("hotfix","hotfix-incremental-release.py")
p=load("publication_fixture","promotion-publish-command-test.py")
NOW=p.NOW
KEY="6"*32

class Fixture:
    def __init__(self):
        x=self.x=p.Fixture()
        x.permit()
        result=x.run()
        assert result["status"]=="PUBLISHED_AWAITING_LIVE_CHECKS"
        f=self.f=x.f
        self.baseline=copy.deepcopy(result["journal"])
        # Reproduce the actual nine-row continuation history; central was reconciled already.
        prior=h.s.journal_module.Journal("synthetic_doc",h.BASE_RUN,h.BASE,f.docs.request,mode="PUBLISH")
        rows=copy.deepcopy(self.baseline)
        for role in h.CLIENTS:rows[role]["phase"]="staged"
        for role in h.CLIENTS:
            for phase in ("publish_editor_attempt","pointer_attempt","published_verified"):
                rows[role]["phase"]=phase
                prior(copy.deepcopy(rows))
        assert rows==self.baseline and prior.seq==9
        self.store=h.s.journal_module.Journal("synthetic_doc","10001-1",h.HOT,f.docs.request,mode="PUBLISH")
        self.record={"candidate":h.HOT,"operation":"HOTFIX_PUBLISH","request":KEY,"issued":NOW-1,
            "expires":NOW+900,"approval":"new_hotfix_approval","backup_ref":"new_private_backup",
            "baseline_run":h.BASE_RUN,"baseline_digest":prior.previous,
            "evidence":{k:{"verified":True,"reference":"synthetic_"+k} for k in h.EVIDENCE}}
        self.patches={role:{("Code","SERVER_JS"):"cosmetic "+role} for role in h.CLIENTS}
        self.old=copy.deepcopy(f.editor)
        f.calls.clear();f.mutations.clear()
    def permit(self):
        self.f.docs.text+=h.PREFIX+json.dumps(self.record)+"\n"
    def run(self):
        f=self.f
        with patch.object(h.s.inventory,"SPECS",f.specs),patch.object(h.e,"TARGETS",f.pins),patch.object(h.s.inventory,"STAFF_PROD_PARENT",h.o.sha(f.parent)):
            return h.run(f.plan,f.sources,self.patches,f.ids,("read","write","deploy"),self.store,KEY,
                         request=self.x.request,clock=lambda:NOW,sleep=lambda _:None)

class Tests(unittest.TestCase):
    def test_exact_incremental_mutations(self):
        f=Fixture();f.permit()
        result=f.run()
        self.assertEqual(result["status"],"PUBLISHED_AWAITING_LIVE_CHECKS")
        self.assertEqual(f.f.mutations,[(r,a) for r in h.CLIENTS for a in ("editor","version","pointer")])
        self.assertEqual(f.store.seq,15)
        self.assertEqual(f.x.active,{"central":7,"admin":6,"personal":4,"staff":6})
        self.assertEqual(f.f.editor["central"],f.old["central"])
        for role in h.CLIENTS:
            self.assertEqual(f.f.versions[role][h.VERSIONS[role]],f.old[role])
            self.assertEqual(f.f.editor[role][("appsscript","JSON")],f.old[role][("appsscript","JSON")])
    def test_missing_approval_and_false_evidence_prevent_script_access(self):
        f=Fixture()
        with self.assertRaisesRegex(ValueError,"missing_or_ambiguous_hotfix_approval"):f.run()
        self.assertEqual(f.f.calls,[])
        f.record["evidence"]["tests"]["verified"]=False;f.permit()
        with self.assertRaisesRegex(ValueError,"hotfix_evidence_not_verified"):f.run()
        self.assertEqual(f.f.calls,[])
    def test_editor_drift_blocks_all_mutations(self):
        f=Fixture();f.permit()
        f.f.editor["staff"][("Code","SERVER_JS")]="unreviewed"
        with self.assertRaisesRegex(ValueError,"hotfix_source_drift"):f.run()
        self.assertEqual(f.f.mutations,[])
        self.assertEqual(f.store.seq,0)
    def test_uncertain_pointer_stops_without_retry(self):
        f=Fixture();f.permit();f.x.fail=True
        with self.assertRaisesRegex(ValueError,"hotfix_stopped_reconcile"):f.run()
        self.assertEqual(f.f.mutations,[("admin","editor"),("admin","version"),("admin","pointer")])
        self.assertEqual(f.store.seq,4)
        self.assertEqual(f.x.active["admin"],6)
        self.assertEqual(f.x.active["personal"],3)
    def test_later_checkpoint_requires_reconciliation(self):
        f=Fixture();f.permit()
        other=h.s.journal_module.Journal("synthetic_doc","22222-1",h.HOT,f.f.docs.request,mode="PUBLISH")
        other(f.baseline)
        with self.assertRaisesRegex(ValueError,"later_publication_requires_reconciliation"):f.run()
        self.assertEqual(f.f.calls,[])
    def test_stale_consistent_reads_converge_without_mutations(self):
        old=h.e.Snapshot("p","d",3,{"x":"old"},{"x":"new"},{"config":"same"})
        new=h.e.Snapshot("p","d",4,{"x":"new"},{"x":"new"},{"config":"same"})
        class Adapter:
            def __init__(self):self.values=iter((old,old,new))
            def observe(self,role):return next(self.values)
        self.assertEqual(h.converge(Adapter(),"personal",old,(3,old.published,old.editor),(4,new.published,new.editor),lambda _:None),new)
    def test_exact_git_patch(self):
        plan,sources,patches=h.inputs()
        self.assertEqual(set(patches),set(h.CLIENTS))
        self.assertEqual(sum(len(x) for x in patches.values()),4)
        self.assertEqual(plan["candidateSourceCommit"],h.BASE)

if __name__=="__main__":unittest.main(verbosity=2)
