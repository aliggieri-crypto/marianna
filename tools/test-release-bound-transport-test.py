"""Synthetic integration through the real request shapes and durable journal protocol."""
import copy
import importlib.util
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit,parse_qs

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m

b=load("bound","test-release-bound-transport.py")
i=load("integrate_bound","test-release-maintenance-integration.py")
m=load("maintenance_bound","notification-maintenance.py")
mf=load("maintenance_fixture_bound","notification-maintenance-test.py")
jf=load("journal_fixture_bound","test-release-journal-test.py")

class Fixture:
    def __init__(self):
        self.f=mf.Fixture();self.doc=jf.Document()
        self.ids={r:"synthetic_"+r for r in b.ROLES}
        self.dids={r:"synthetic_deployment_"+r for r in b.ROLES}
        self.specs=copy.deepcopy(b.a.inventory.SPECS)
        self.sources={r:{("appsscript","JSON"):"{}",("Codice","SERVER_JS"):"old"} for r in b.ROLES}
        self.sources["staff"][("Codice","SERVER_JS")]="testSpreadsheetId: 'synthetic_parent'"
        self.editor=copy.deepcopy(self.sources)
        self.native={r:{3:copy.deepcopy(self.sources[r])} for r in b.ROLES}
        self.active={r:3 for r in b.ROLES}
        self.calls=[];self.fail=None;self.authorized=True
        for r in b.ROLES:
            title,ver,_=self.specs["TEST"][r]
            self.specs["TEST"][r]=(title,ver,b.a.inventory.hashtext(self.dids[r]))
    def target(self,r):
        return {"deploymentId":self.dids[r],"deploymentConfig":{"scriptId":self.ids[r],"versionNumber":self.active[r],"description":"keep","manifestFileName":"appsscript"},"entryPoints":[{"entryPointType":"WEB_APP","webApp":{"url":"https://example.invalid"}}]}
    def files(self,r,source):
        return {"scriptId":self.ids[r],"files":[{"name":n,"type":k,"source":v} for (n,k),v in source.items()]}
    def http(self,method,url,token,body):
        self.calls.append((method,url,token))
        u=urlsplit(url)
        if u.netloc=="docs.googleapis.com":
            assert token=="docs" and u.path in ("/v1/documents/synthetic","/v1/documents/synthetic:batchUpdate")
            return self.doc.request(method,body)
        assert u.netloc=="script.googleapis.com"
        parts=u.path.split("/");r=next(r for r in self.ids if self.ids[r]==parts[3])
        suffix="/".join(parts[4:])
        assert token==("deploy" if suffix.startswith("deployments") else "read" if method=="GET" else "write")
        if method=="GET":
            if not suffix:return {"scriptId":self.ids[r],"title":self.specs["TEST"][r][0],"parentId":"synthetic_parent"}
            if suffix=="deployments":return {"deployments":[self.target(r)]}
            if suffix.startswith("deployments/"):return self.target(r)
            if suffix=="content":
                q=parse_qs(u.query)
                return self.files(r,self.native[r][int(q["versionNumber"][0])] if q else self.editor[r])
        if method=="PUT" and suffix=="content":
            self.editor[r]=b.a.inventory.source_map({"scriptId":self.ids[r],"files":body["files"]},self.ids[r])
            return self.files(r,self.editor[r])
        if method=="POST" and suffix=="versions":
            v=max(self.native[r])+1;self.native[r][v]=copy.deepcopy(self.editor[r])
            if self.fail=="version":raise TimeoutError("synthetic response lost")
            return {"scriptId":self.ids[r],"versionNumber":v}
        if method=="PUT" and suffix.startswith("deployments/"):
            self.active[r]=body["deploymentConfig"]["versionNumber"]
            if self.fail=="pointer":raise TimeoutError("synthetic response lost")
            return self.target(r)
        raise AssertionError("unexpected synthetic request")
    def prepare(self):
        order=list(b.a.ROLES)
        read=b.a.GoogleAdapter("TEST",self.ids,lambda k,m,u,x:self.http(m,u,"deploy" if k=="deployment" else "read",x),sleep=lambda _:None)
        self.initial={r:read.observe(r) for r in order}
        self.updated={r:copy.deepcopy(s.published) for r,s in self.initial.items()}
        self.updated["admin"][("Codice","SERVER_JS")]="new"
        self.approved={"admin":{("Codice","SERVER_JS")}}
        self.rows={r:{"backup":None,"release":s.version,"phase":"published_verified","project":s.project_fingerprint,"deployment":s.deployment_fingerprint,"metadata":b.j.digest(s.deployment_metadata)} for r,s in self.initial.items()}
        self.order=order
    def transport(self,gate=lambda *_:True):
        return b.TestTransport(self.ids,("read","write","deploy"),self.initial,self.updated,self.approved,self.rows,gate,http=self.http)
    def run(self,*,preserved_heads=None):
        self.prepare()
        docs=b.DocsTransport("synthetic","docs",authorize=lambda:self.authorized,http=self.http)
        journal=b.j.TestJournal("synthetic",mf.REQ,"f"*40,docs)
        self.journal=journal
        return i.integrate(core=b.c,maintenance=m,controller=self.f.controller,
            request=mf.REQ,expires=self.f.expiry,adapter_factory=b.factory(ids=self.ids,tokens=("read","write","deploy"),initial=self.initial,updated=self.updated,approved=self.approved,rows=self.rows,verify_authorization=lambda:self.authorized,sleep=lambda _:None,http=self.http),
            initial=self.initial,updated=self.updated,approved=self.approved,order=self.order,rows=self.rows,gates=object(),metadata_digest=b.j.digest,
            verify_authorization=lambda:self.authorized,verify_guard_compatibility=lambda:True,
            store=journal.append,read_store=journal.read,verify_live=lambda:True,clock=lambda:self.f.now,sleep=self.f.sleep,preserved_heads=preserved_heads)
    def writes(self):
        return [x for x in self.calls if x[0]!="GET" and "script.googleapis.com" in x[1]]

class Tests(unittest.TestCase):
    def setUp(self):
        self.x=Fixture();p=patch.object(b.a.inventory,"SPECS",self.x.specs);p.start();self.addCleanup(p.stop)
    def test_complete_real_adapter_and_journal_protocol(self):
        x=self.x;x.run()
        self.assertEqual([w[0] for w in x.writes()],["PUT","POST","PUT"])
        self.assertEqual(x.active["admin"],4)
        self.assertTrue(all(x.active[r]==3 for r in b.ROLES-{"admin"}))
        self.assertEqual(x.journal.read()["phase"],"resumed_verified")
        self.assertEqual(x.doc.posts,11)
        self.assertEqual(x.f.calls.count("resume"),1)
    def test_uncertain_version_and_pointer_no_retry_no_resume(self):
        for phase in ("version","pointer"):
            x=Fixture();x.fail=phase
            with self.assertRaises(TimeoutError):x.run()
            self.assertEqual(len(x.writes()),2 if phase=="version" else 3)
            self.assertEqual(x.journal.read()["journal"]["admin"]["phase"],phase+"_attempt")
            self.assertTrue(x.f.paused);self.assertNotIn("resume",x.f.calls)
    def test_scope_and_exact_source_blocked(self):
        x=self.x;x.prepare();t=x.transport()
        url="https://script.googleapis.com/v1/projects/"+x.ids["admin"]+"/content"
        with self.assertRaisesRegex(ValueError,"candidate_content_mismatch"):t("project","PUT",url,{"files":x.files("admin",x.sources["admin"])["files"]})
        with self.assertRaises(ValueError):t("project","PUT",url.replace(x.ids["admin"],x.ids["personal"]),{})
        self.assertEqual(x.writes(),[])
    def test_wrong_deployment_pin_rejected(self):
        x=self.x;x.prepare();x.initial["admin"]=copy.copy(x.initial["personal"])
        with self.assertRaises(ValueError):x.transport()
        self.assertEqual(x.writes(),[])
    def test_gate_revoked_and_destination_rejected(self):
        x=self.x;x.prepare();t=x.transport(lambda *_:False)
        url="https://script.googleapis.com/v1/projects/"+x.ids["admin"]+"/versions"
        with self.assertRaises(ValueError):t("project","POST",url,{"description":"Marianna coordinated reviewed candidate"})
        with self.assertRaises(ValueError):t("project","GET","https://example.invalid/",None)
        self.assertEqual(x.writes(),[])
    def test_docs_transport_requires_authorization_and_revision(self):
        x=self.x;t=b.DocsTransport("synthetic","docs",authorize=lambda:False,http=x.http)
        with self.assertRaises(ValueError):t("POST",{})
        t=b.DocsTransport("synthetic","docs",authorize=lambda:True,http=x.http)
        with self.assertRaises(ValueError):t("POST",{"requests":[],"writeControl":{}})
        self.assertEqual(x.doc.posts,0)
    def test_original_test_adapter_stays_readonly(self):
        with self.assertRaises(ValueError):b.a.GoogleAdapter("TEST",self.x.ids,lambda *_:None,write_enabled=True)
    def test_journal_uncertainty_stops_before_script_write(self):
        x=self.x;x.doc.fail="timeout"
        with self.assertRaises(TimeoutError):x.run()
        self.assertEqual(x.writes(),[]);self.assertEqual(x.doc.posts,1)

    def prepare_divergence(self,role):
        x=self.x
        x.editor[role][("Unpublished","SERVER_JS")]="keep"
        x.native[role][4]=copy.deepcopy(x.editor[role])
    def test_scoped_release_preserves_two_divergent_dependencies(self):
        x=self.x
        for role in ("central","staff"):self.prepare_divergence(role)
        x.run(preserved_heads={"central":4,"staff":4})
        self.assertEqual(len(x.writes()),3)
        self.assertTrue(all(x.ids["admin"] in w[1] for w in x.writes()))
        for role in ("central","staff"):
            self.assertEqual(x.active[role],3)
            self.assertEqual(x.editor[role],x.native[role][4])
            self.assertEqual(x.journal.read()["journal"][role]["release"],3)
        self.assertEqual(x.journal.read()["phase"],"resumed_verified")
    def test_missing_or_wrong_preservation_pin_stops_before_pause(self):
        x=self.x;self.prepare_divergence("central")
        for pins in (None,{"central":3}):
            with self.assertRaises(ValueError):x.run(preserved_heads=pins)
            self.assertEqual(x.writes(),[])
            self.assertEqual(x.f.calls.count("pause"),0)
            self.assertEqual(x.doc.posts,0)
    def test_changed_role_head_divergence_still_forbidden(self):
        x=self.x;self.prepare_divergence("admin")
        with self.assertRaisesRegex(ValueError,"unreconciled_editor"):
            x.run(preserved_heads={"admin":4})
        self.assertEqual(x.writes(),[])
        self.assertEqual(x.f.calls.count("pause"),0)
    def test_preserved_dependency_drift_after_write_blocks_resume(self):
        x=self.x;self.prepare_divergence("central");original=x.http
        def drift(method,url,token,body):
            result=original(method,url,token,body)
            if method=="PUT" and "/deployments/" in url:
                x.editor["central"][("Unpublished","SERVER_JS")]="external edit"
            return result
        x.http=drift
        with self.assertRaisesRegex(ValueError,"final_readback_failed"):
            x.run(preserved_heads={"central":4})
        self.assertEqual(len(x.writes()),3)
        self.assertNotIn("resume",x.f.calls)
        self.assertTrue(x.f.paused)
if __name__=="__main__":unittest.main(verbosity=2)
