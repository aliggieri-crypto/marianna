"""Synthetic tests of scoped release, actual bound adapter and private checkpoints."""
import copy,runpy,unittest
from pathlib import Path
from unittest.mock import patch
r=runpy.run_path(str(Path(__file__).with_name("approval-test-scoped-release.py")))
f=runpy.run_path(str(Path(__file__).with_name("test-release-bound-transport-test.py")))
b=r["b"];a=r["a"];j=r["j"];q=r["q"];mf=f["mf"]

class Tests(unittest.TestCase):
    def fixture(self):
        x=f["Fixture"]()
        for role,v in r["VERSIONS"].items():
            if role in r["ORDER"]:x.sources[role][("Portal","HTML")]="old"
            x.editor[role]=copy.deepcopy(x.sources[role])
            if role not in r["ORDER"]:x.editor[role][("Preserve","SERVER_JS")]="unpublished"
            x.native[role]={v:copy.deepcopy(x.sources[role])};x.active[role]=v
        p=patch.object(a.inventory,"SPECS",x.specs);p.start();self.addCleanup(p.stop)
        reader=a.GoogleAdapter("TEST",x.ids,lambda k,m,u,z:x.http(m,u,"deploy" if k=="deployment" else "read",z),sleep=lambda _:None)
        x.initial={role:reader.observe(role) for role in r["ALL"]}
        x.updated={role:copy.deepcopy(s.published) for role,s in x.initial.items()}
        for role in r["ORDER"]:x.updated[role][("Portal","HTML")]="new"
        x.approved={role:{("Portal","HTML")} for role in r["ORDER"]}
        x.rows=r["rows_for"](x.initial)
        return x
    def run_release(self,x):
        docs=b.DocsTransport("synthetic","docs",authorize=lambda:True,http=x.http)
        journal=j.TestJournal("synthetic",mf.REQ,r["PIN"],docs)
        x.journal=journal;last=None;seq=0;current=None
        def persist(phase):
            nonlocal last,seq
            self.assertEqual(journal.read(),last)
            entry={"request":mf.REQ,"expires":x.f.expiry,"sequence":seq+1,"phase":phase,"journal":copy.deepcopy(x.rows)}
            journal.append(entry);last=entry;seq+=1
            return True
        def gate():return x.authorized and current is not None and current()
        def checkpoint(rows):
            self.assertEqual(rows,x.rows)
            return gate() and persist("release_checkpoint")
        def permit(role,action):
            return gate() and last["journal"]==x.rows and x.rows[role]["phase"]==action+"_attempt"
        adapter=b.factory(ids=x.ids,tokens=("read","write","deploy"),initial=x.initial,updated=x.updated,approved=x.approved,rows=x.rows,verify_authorization=gate,sleep=lambda _:None,http=x.http)(checkpoint,permit)
        def publish(g):
            nonlocal current
            current=g
            return r["execute"](adapter,x.initial,x.updated,x.approved,x.rows,object(),gate,sleep=lambda _:None)
        r["validate"](x.initial,x.updated,x.approved)
        return q.m.guarded_release(x.f.controller,mf.REQ,x.f.expiry,
            verify_baseline=lambda:x.authorized and all(adapter.observe(role)==x.initial[role] for role in r["ALL"]),
            publish=publish,verify_release=lambda:gate() and r["verify_final"](adapter,x.initial,x.updated,x.rows),
            checkpoint=persist,clock=lambda:x.f.now,sleep=x.f.sleep)
    def test_only_two_html_and_preserved_divergent_head(self):
        x=self.fixture();self.run_release(x)
        self.assertEqual(len(x.writes()),6)
        for role in r["ALL"]:
            if role in r["ORDER"]:self.assertEqual(x.active[role],r["VERSIONS"][role]+1)
            else:
                self.assertEqual(x.active[role],r["VERSIONS"][role])
                self.assertEqual(x.editor[role],x.initial[role].editor)
                self.assertNotEqual(x.editor[role],x.initial[role].published)
                self.assertFalse(any(x.ids[role] in w[1] for w in x.writes()))
        self.assertEqual(x.journal.read()["phase"],"resumed_verified")
        self.assertEqual(x.f.calls.count("resume"),1)
    def test_scope_and_head_changed_portal_blocked(self):
        for kind in ("central","staff","manifest","portal_head"):
            x=self.fixture()
            if kind in ("central","staff"):x.updated[kind][("Bad","HTML")]="bad"
            elif kind=="manifest":x.updated["admin"][("appsscript","JSON")]='{"bad":1}'
            else:x.initial["admin"].editor[("Bad","HTML")]="bad"
            with self.assertRaises(ValueError):self.run_release(x)
            self.assertEqual(x.writes(),[])
    def test_lost_pointer_no_retry_no_resume(self):
        x=self.fixture();x.fail="pointer"
        with self.assertRaises(TimeoutError):self.run_release(x)
        self.assertEqual(len(x.writes()),3);self.assertEqual(x.active["personal"],74)
        self.assertEqual(x.journal.read()["journal"]["admin"]["phase"],"pointer_attempt")
        self.assertNotIn("resume",x.f.calls)
    def test_backup_drift_and_preserved_head_drift_detected(self):
        for kind in ("native","head"):
            x=self.fixture()
            if kind=="native":x.native["central"][59][("Bad","HTML")]="bad"
            else:x.editor["central"][("Bad","HTML")]="bad"
            with self.assertRaises(ValueError):self.run_release(x)
            self.assertEqual(x.writes(),[])
    def test_scope_fingerprint_binds_head(self):
        x=self.fixture();before=r["fingerprint"](x.initial,x.updated,x.approved)
        x.initial["staff"].editor[("Preserve","SERVER_JS")]="different"
        self.assertNotEqual(before,r["fingerprint"](x.initial,x.updated,x.approved))

if __name__=="__main__":unittest.main(verbosity=2)
