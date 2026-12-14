"""Synthetic integration through the real Apps Script and Docs request shapes."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit,parse_qs

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    mod=importlib.util.module_from_spec(spec);sys.modules[name]=mod;spec.loader.exec_module(mod);return mod

b=load("prod_bound","prod-release-bound-transport.py")
NOW=1000000
REQ="a"*32
CANDIDATE="b"*40
EXPIRY=NOW+1200000

class Fixture:
    def __init__(self):
        self.ids={r:"synthetic_"+r for r in b.ROLES}
        self.dids={r:"synthetic_deployment_"+r for r in b.ROLES}
        self.specs=copy.deepcopy(b.a.inventory.SPECS)
        self.sources={r:{("appsscript","JSON"):"{}",("Codice","SERVER_JS"):r+" old"} for r in b.ROLES}
        self.editor=copy.deepcopy(self.sources)
        self.active=dict(b.i.VERSIONS)
        self.native={r:{v:copy.deepcopy(self.sources[r])} for r,v in self.active.items()}
        for r in b.ROLES:
            self.specs["PROD"][r]=(self.specs["PROD"][r][0],self.active[r],b.a.inventory.hashtext(self.dids[r]))
        self.calls=[];self.commands=[];self.paused=False;self.fail=None
        self.doc="BLOCCATO PRIMA DELLE SCRITTURE\n";self.rev=1
        self.order=["central","admin","personal","staff"]
    def target(self,r):
        return {"deploymentId":self.dids[r],"deploymentConfig":{"scriptId":self.ids[r],"versionNumber":self.active[r],
                "description":"keep","manifestFileName":"appsscript"},"entryPoints":[{"entryPointType":"WEB_APP","webApp":{"url":"https://example.invalid"}}]}
    def files(self,r,source):
        return {"scriptId":self.ids[r],"files":[{"name":n,"type":k,"source":v} for (n,k),v in source.items()]}
    def http(self,method,url,token,body):
        self.calls.append((method,url,token))
        u=urlsplit(url)
        assert u.netloc=="script.googleapis.com"
        parts=u.path.split("/");r=next(r for r in self.ids if self.ids[r]==parts[3])
        suffix="/".join(parts[4:])
        assert token==("deploy" if suffix.startswith("deployments") else "read" if method=="GET" else "write")
        if method=="GET":
            if self.fail=="revocation" and suffix=="content" and '"phase":"editor_attempt"' in self.doc:
                self.doc=self.doc.replace(b.APPROVAL,"ARCHIVED_REVOKED_"+b.APPROVAL)
                self.rev+=1
                self.fail=None
            if not suffix:return {"scriptId":self.ids[r],"title":self.specs["PROD"][r][0],"parentId":"synthetic_parent"}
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
            if self.fail=="version":raise TimeoutError()
            return {"scriptId":self.ids[r],"versionNumber":v}
        if method=="PUT" and suffix.startswith("deployments/"):
            self.active[r]=body["deploymentConfig"]["versionNumber"]
            if self.fail=="pointer":raise TimeoutError()
            return self.target(r)
        raise AssertionError("unexpected synthetic request")
    def docs(self,method,body):
        self.calls.append((method,"docs","docs"))
        if method=="GET":
            return {"documentId":"synthetic_doc","title":b.j.TITLE,"revisionId":str(self.rev),
                    "body":{"content":[{"endIndex":len(self.doc)+1,"paragraph":{"elements":[{"textRun":{"content":self.doc}}]}}]}}
        assert method=="POST" and body["writeControl"]=={"requiredRevisionId":str(self.rev)}
        ins=body["requests"][0]["insertText"]
        assert ins["location"]["index"]==len(self.doc)
        self.doc=self.doc[:-1]+ins["text"]+self.doc[-1:];self.rev+=1
        if self.fail=="docs":raise TimeoutError()
        return {"documentId":"synthetic_doc"}
    def status(self):
        return {"state":"PAUSED" if self.paused else "RUNNING_IDLE","request":REQ if self.paused else None,
                "expires":EXPIRY if self.paused else None,"expired":False,"active":None,"quiescent":self.paused}
    def pause(self,req):
        self.commands.append("pause");self.paused=True
        return self.status()
    def resume(self,req):
        self.commands.append("resume");self.paused=False
        return self.status()
    def prepare(self):
        reader=b.a.GoogleAdapter("PROD",self.ids,lambda k,m,u,x:self.http(m,u,"deploy" if k=="deployment" else "read",x),sleep=lambda _:None)
        self.initial={r:reader.observe(r) for r in self.order}
        self.updated={r:copy.deepcopy(s.published) for r,s in self.initial.items()}
        self.updated["admin"][("Codice","SERVER_JS")]="new"
        self.approved={"admin":{("Codice","SERVER_JS")}}
        self.rows={r:{"backup":s.version-1,"release":s.version,"phase":"published_verified","project":s.project_fingerprint,
                      "deployment":s.deployment_fingerprint,"metadata":b.metadata_digest(s.deployment_metadata)} for r,s in self.initial.items()}
        self.prior=copy.deepcopy(self.rows)
        self.binding={"candidate":CANDIDATE,"request":REQ,"expires":EXPIRY,"order":self.order,
             "baseline":{k:{"version":v.version,"project":v.project_fingerprint,"deployment":v.deployment_fingerprint,
                            "metadata":b.metadata_digest(v.deployment_metadata),"source":b.i.source_digest(v.published)} for k,v in self.initial.items()},
             "result":{k:b.i.source_digest(v) for k,v in self.updated.items()},
             "units":{"admin":[["Codice","SERVER_JS"]]}}
        self.approval={"operation":"PROD_INCREMENTAL_PUBLISH","binding":self.binding,"issued":NOW-1,"prior_digest":b.PRIOR,
                       "evidence":{k:{"verified":True,"reference":"synthetic_"+k} for k in b.EVIDENCE}}
        self.store=b.j.Journal("synthetic_doc","10001-1",CANDIDATE,self.docs,mode="PUBLISH")
        self.calls.clear()
    def permit(self):
        self.doc+=b.APPROVAL+json.dumps(self.approval)+"\n"
    def run(self):
        with patch.object(b,"verify_prior",return_value=copy.deepcopy(self.prior)):
            return b.run(ids=self.ids,tokens=("read","write","deploy"),initial=self.initial,updated=self.updated,
                         approved=self.approved,order=self.order,rows=self.rows,gates=object(),request=REQ,expires=EXPIRY,
                         candidate=CANDIDATE,controller=self,store=self.store,http=self.http,verify_live=lambda:True,
                         clock=lambda:NOW,sleep=lambda _:None)
    def writes(self):
        return [x for x in self.calls if x[0]!="GET" and "script.googleapis.com" in x[1]]
    def transport(self):
        return b.BoundTransport(self.ids,("read","write","deploy"),self.initial,self.updated,self.approved,self.rows,
                                lambda *_:True,lambda *_:True,http=self.http)

class Tests(unittest.TestCase):
    def setUp(self):
        self.f=Fixture()
        patches=[patch.object(b.a.inventory,"SPECS",self.f.specs),patch.object(b.a.inventory,"STAFF_PROD_PARENT",b.a.inventory.hashtext("synthetic_parent"))]
        for p in patches:p.start();self.addCleanup(p.stop)
        self.f.prepare()
        central=self.f.initial["central"]
        for p in [patch.object(b.i,"GUARD_DIGEST",b.i.source_digest(central.published)),
                  patch.object(b.i,"GUARD_IDENTITY",(central.project_fingerprint,central.deployment_fingerprint,b.metadata_digest(central.deployment_metadata)))]:
            p.start();self.addCleanup(p.stop)
    def test_complete_real_adapter_and_cas(self):
        f=self.f;f.permit();result=f.run()
        self.assertEqual(result["status"],"RELEASE_VERIFIED_NOTIFICATIONS_RUNNING")
        self.assertEqual([x[0] for x in f.writes()],["PUT","POST","PUT"])
        self.assertEqual(f.active,{"central":8,"admin":7,"personal":4,"staff":6})
        self.assertEqual(f.commands,["pause","resume"])
        self.assertEqual(f.editor["central"],f.sources["central"])
        rows=[json.loads(line[len(b.PREFIX):]) for line in f.doc.splitlines() if line.startswith(b.PREFIX)]
        self.assertEqual(len(rows),11)
        self.assertEqual(rows[-1]["phase"],"resumed_verified")
        self.assertEqual(rows[-1]["digest"],result["checkpoint_digest"])
        self.assertLessEqual(result["api_counts"]["script_get"],130)
        self.assertLessEqual(result["api_counts"]["docs_get"],32)
        self.assertEqual(result["api_counts"]["script_write"],3)
        self.assertEqual(result["api_counts"]["docs_write"],11)
        self.assertEqual(result["api_counts"]["signed_write"],2)
        print("OPTIMIZED_API_COUNTS",result["api_counts"],flush=True)
        print("SYNTHETIC_BOUND_CALLS",{"script_get":sum(x[0]=="GET" and "script.googleapis.com" in x[1] for x in f.calls),
              "script_write":len(f.writes()),"docs_get":sum(x[:2]==("GET","docs") for x in f.calls),
              "docs_write":sum(x[:2]==("POST","docs") for x in f.calls)},flush=True)
    def test_missing_approval(self):
        with self.assertRaisesRegex(ValueError,"missing_or_ambiguous_clearance"):self.f.run()
        self.assertEqual(self.f.commands,[]);self.assertEqual(self.f.writes(),[])
    def test_approval_scope(self):
        f=self.f;f.approval["binding"]["candidate"]="c"*40;f.permit()
        with self.assertRaisesRegex(ValueError,"clearance_scope_mismatch"):f.run()
        self.assertEqual(f.commands,[]);self.assertEqual(f.writes(),[])
    def test_invalid_evidence(self):
        f=self.f;f.approval["evidence"]["backup"]["verified"]=False;f.permit()
        with self.assertRaisesRegex(ValueError,"evidence_not_verified"):f.run()
        self.assertEqual(f.commands,[]);self.assertEqual(f.writes(),[])
    def test_uncertain_docs_append(self):
        f=self.f;f.permit();f.fail="docs"
        with self.assertRaises(TimeoutError):f.run()
        self.assertEqual(f.commands,[]);self.assertEqual(f.writes(),[])
        self.assertEqual(sum(x[:2]==("POST","docs") for x in f.calls),1)
    def test_uncertain_pointer(self):
        f=self.f;f.permit();f.fail="pointer"
        with self.assertRaises(TimeoutError):f.run()
        self.assertEqual(len(f.writes()),3);self.assertTrue(f.paused)
        self.assertEqual(f.commands,["pause"])
    def test_scope_and_destination(self):
        f=self.f;t=f.transport();url="https://script.googleapis.com/v1/projects/"+f.ids["admin"]+"/content"
        with self.assertRaisesRegex(ValueError,"candidate_content_mismatch"):
            t("project","PUT",url,{"files":f.files("admin",f.sources["admin"])["files"]})
        with self.assertRaises(ValueError):t("project","PUT",url.replace(f.ids["admin"],f.ids["central"]),{})
        with self.assertRaises(ValueError):t("project","GET","https://example.invalid/",None)
        self.assertEqual(f.writes(),[])
    def test_private_clearance_revoked_after_checkpoint(self):
        f=self.f;f.permit();f.fail="revocation"
        with self.assertRaisesRegex(ValueError,"private_record_changed"):f.run()
        self.assertEqual(f.writes(),[])
        self.assertEqual(f.commands,["pause"])
    def test_budget_latch_and_readonly(self):
        B=b.budget_module.Budget
        ticks=[0.0];sent=[]
        def sleep(n):ticks[0]+=n
        budget=B(1,clock=lambda:ticks[0],sleep=sleep)
        for n in range(3):budget.call("script_write",lambda:sent.append(ticks[0]))
        self.assertEqual(sent,[0.0,1.5,3.0])
        with self.assertRaisesRegex(ValueError,"request_budget_exhausted"):
            budget.call("script_write",lambda:sent.append(99))
        with self.assertRaisesRegex(ValueError,"request_budget_latched"):
            budget.call("script_get",lambda:sent.append(99))
        self.assertEqual(len(sent),3)
        read=B(1,readonly=True,clock=lambda:ticks[0],sleep=sleep)
        with self.assertRaisesRegex(ValueError,"request_budget_exhausted"):
            read.call("signed_write",lambda:sent.append(99))
        self.assertEqual(len(sent),3)
    def test_gate_revoked(self):
        f=self.f;t=f.transport();t.gate=lambda *_:False
        url="https://script.googleapis.com/v1/projects/"+f.ids["admin"]+"/versions"
        with self.assertRaises(ValueError):t("project","POST",url,{"description":"Marianna coordinated reviewed candidate"})
        self.assertEqual(f.writes(),[])
    def test_prior_identity(self):
        f=self.f;f.prior["admin"]["project"]="0"*64;f.rows=copy.deepcopy(f.prior);f.permit()
        with self.assertRaises(ValueError):f.run()
        self.assertEqual(f.commands,[]);self.assertEqual(f.writes(),[])

if __name__=="__main__":unittest.main(verbosity=2)
