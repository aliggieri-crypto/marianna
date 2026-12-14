"""Actual journal/transport/observer integration against synthetic HTTP/Docs."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
spec=importlib.util.spec_from_file_location("binding",Path(__file__).with_name("prod-maintenance-bootstrap-binding.py"))
m=importlib.util.module_from_spec(spec);sys.modules[spec.name]=m;spec.loader.exec_module(m)
b,j=m.b,m.j
class Fixture:
    def __init__(self):
        self.ids={r:r+"-fixture" for r in m.VERSIONS}
        self.did="central-deployment-fixture"
        self.pin=b.o.sha(self.did)
        self.tokens=("read-fixture","write-fixture","deployment-fixture")
        self.target={"deploymentId":self.did,"deploymentConfig":{"scriptId":self.ids["central"],"manifestFileName":"appsscript","description":"fixture","versionNumber":7},"entryPoints":[{"entryPointType":"WEB_APP","webApp":{"url":"https://script.google.com/macros/s/"+self.did+"/exec"}}]}
        self.base={}
        plan=json.loads((b.ROOT/"promotion-release-plan.json").read_text())
        for op in plan["projects"]["central"]["operations"]:
            k=(op["name"],op["type"])
            if k==b.MANIFEST:
                self.base[k]=json.dumps({"webapp":{"access":"ANYONE_ANONYMOUS","executeAs":"USER_DEPLOYING"},"dependencies":{"enabledAdvancedServices":[{"serviceId":"sheets"}]}})
            else:self.base[k]=b.o.git("show",m.PRIOR_CANDIDATE+":"+op["candidatePath"]).decode()
        self.head=copy.deepcopy(self.base);self.versions={7:copy.deepcopy(self.base)}
        meta={"config":{k:v for k,v in self.target["deploymentConfig"].items() if k!="versionNumber"},"entryPoints":self.target["entryPoints"]}
        self.initial=b.e.Snapshot(b.o.sha(self.ids["central"]),self.pin,7,self.base,self.base,meta)
        self.wanted=b.assemble_exact(self.base,b.generated())
        self.rows={r:{"backup":v-1,"release":v,"phase":"published_verified","project":"a"*64,"deployment":b.e.TARGETS[r],"metadata":"b"*64} for r,v in m.VERSIONS.items()}
        row=b.checkpoint_row("editor_attempt",self.initial,self.wanted,None)
        self.rows["central"].update(project=row["project"],deployment=row["deployment"],metadata=row["metadata"])
        prior={"run":m.PRIOR_RUN,"candidate":m.PRIOR_CANDIDATE,"mode":"PUBLISH","seq":1,"previous":"0"*64,"journal":self.rows}
        prior["digest"]=j.sha(j.canonical(prior))
        self.now=1000;self.request="1"*32;self.candidate="2"*40
        self.approval={"operation":"PROD_MAINTENANCE_INSTALL","candidate":self.candidate,"request":self.request,"issued":900,"expires":1900,"prior_digest":prior["digest"],"baseline":row["baseline"],"result":row["candidate"],"project":row["project"],"deployment":row["deployment"],"metadata":row["metadata"],"evidence":{k:{"verified":True,"reference":"fixture-reference"} for k in m.EVIDENCE}}
        self.text="BLOCCATO PRIMA DELLE SCRITTURE\n"+j.PREFIX+j.canonical(prior)+"\n"
        self.revision=1;self.mutations=[];self.appends=0;self.fail=None
        self.store=j.Journal("fixture-doc","123-1",self.candidate,self.docs,mode="PUBLISH")
    def add_approval(self):self.text+=m.PREFIX+j.canonical(self.approval)+"\n"
    def docs(self,method,body):
        if method=="GET":return {"documentId":"fixture-doc","title":j.TITLE,"revisionId":str(self.revision),"body":{"content":[{"endIndex":len(self.text)+1,"paragraph":{"elements":[{"textRun":{"content":self.text}}]}}]}}
        assert method=="POST"
        assert body["writeControl"]["requiredRevisionId"]==str(self.revision)
        self.appends+=1;self.revision+=1;self.text+=body["requests"][0]["insertText"]["text"]
        if self.fail=="journal":raise TimeoutError("lost append")
        return {}
    def pack(self,src):return {"scriptId":self.ids["central"],"files":[{"name":n,"type":k,"source":v} for (n,k),v in src.items()]}
    def http(self,method,url,token,body):
        prefix="https://script.googleapis.com/v1/projects/"+self.ids["central"]
        assert url.startswith(prefix), "wrong project"
        suffix=url[len(prefix):]
        if method=="GET":
            if suffix=="":return {"scriptId":self.ids["central"],"title":"Marianna - ponte archivio prod"}
            if suffix=="/deployments":return {"deployments":[copy.deepcopy(self.target)]}
            if suffix=="/deployments/"+self.did:return copy.deepcopy(self.target)
            if suffix=="/content":return self.pack(self.head)
            if suffix.startswith("/content?versionNumber="):return self.pack(self.versions[int(suffix.split("=")[1])])
            raise AssertionError("unexpected read")
        self.mutations.append((method,suffix))
        if suffix=="/content":
            self.head={(x["name"],x["type"]):x["source"] for x in body["files"]}
            if self.fail=="editor":raise TimeoutError("lost write")
            return self.pack(self.head)
        if suffix=="/versions":
            self.versions[8]=copy.deepcopy(self.head)
            return {"scriptId":self.ids["central"],"versionNumber":8}
        if suffix=="/deployments/"+self.did:
            self.target["deploymentConfig"]=copy.deepcopy(body["deploymentConfig"])
            return copy.deepcopy(self.target)
        raise AssertionError("unexpected mutation")
class Tests(unittest.TestCase):
    def setUp(self):
        self.f=Fixture()
        self.patches=[patch.object(b,"BASE_DIGEST",b.o.digest(self.f.base)),patch.object(b,"PIN",self.f.pin),patch.dict(b.e.TARGETS,{"central":self.f.pin}),patch.dict(m.a.inventory.SPECS["PROD"],{"central":("marianna - ponte archivio prod",7,self.f.pin)})]
        for p in self.patches:p.start();self.addCleanup(p.stop)
    def binding(self):return m.Binding(self.f.store,self.f.request,self.f.initial,self.f.wanted,clock=lambda:self.f.now)
    def run_install(self):return m.install(self.f.ids,self.f.tokens,self.f.store,self.f.request,self.f.initial,self.f.wanted,http=self.f.http,clock=lambda:self.f.now,sleep=lambda _:None)
    def test_integrated_three_writes_four_cas_checkpoints(self):
        self.f.add_approval()
        self.assertEqual(self.run_install(),8)
        self.assertEqual(self.f.appends,4)
        self.assertEqual(self.f.mutations,[("PUT","/content"),("POST","/versions"),("PUT","/deployments/"+self.f.did)])
        self.assertEqual(self.f.head,self.f.wanted)
        self.assertEqual(self.f.versions[7],self.f.base)
        self.assertEqual(self.f.store.chain(self.f.text)[0],4)
        self.assertEqual(m.entries(self.f.text)[-1]["journal"]["admin"],self.f.rows["admin"])
    def test_no_approval_no_write(self):
        with self.assertRaisesRegex(ValueError,"clearance"):self.run_install()
        self.assertEqual(self.f.mutations,[])
    def test_wrong_digest_expiry_and_evidence(self):
        for key,value in [("result","0"*64),("expires",999),("evidence",{})]:
            original=copy.deepcopy(self.f.approval);text=self.f.text
            self.f.approval[key]=value;self.f.add_approval()
            with self.assertRaises(ValueError):self.binding()
            self.f.approval=original;self.f.text=text
        self.assertEqual(self.f.mutations,[])
    def test_document_change_and_lost_append_block_before_mutation(self):
        self.f.add_approval();s=self.binding()
        self.f.text+="concurrent change\n"
        with self.assertRaisesRegex(ValueError,"private_record_changed"):s.permit(b.checkpoint_row("editor_attempt",self.f.initial,self.f.wanted,None))
        self.f.text=self.f.text.removesuffix("concurrent change\n");self.f.fail="journal"
        with self.assertRaises(TimeoutError):self.run_install()
        self.assertEqual(self.f.mutations,[]);self.assertEqual(self.f.appends,1)
        with self.assertRaises(ValueError):self.run_install()
    def test_lost_editor_no_repeat(self):
        self.f.add_approval();self.f.fail="editor"
        with self.assertRaises(TimeoutError):self.run_install()
        self.assertEqual(len(self.f.mutations),1);self.assertEqual(self.f.appends,1)
        with self.assertRaises(ValueError):self.run_install()
        self.assertEqual(len(self.f.mutations),1)
    def test_cross_project_and_altered_body_denied(self):
        self.f.add_approval();s=self.binding();adapter=m.CentralAdapter(self.f.ids,self.f.tokens,s,request=self.f.http,sleep=lambda _:None)
        adapter.observe("central")
        row=b.checkpoint_row("editor_attempt",self.f.initial,self.f.wanted,None);s.checkpoint(row)
        with self.assertRaises(ValueError):adapter.put_editor("admin",self.f.wanted)
        with self.assertRaises(ValueError):adapter.put_editor("central",self.f.base)
        with self.assertRaises(ValueError):adapter.stage("project","PUT","https://script.googleapis.com/v1/projects/admin-fixture/content",{"files":[{"name":"appsscript","type":"JSON","source":"{}"}]})
        with self.assertRaisesRegex(ValueError,"unapproved_editor_payload"):adapter.stage("project","PUT","https://script.googleapis.com/v1/projects/central-fixture/content",{"files":[{"name":"appsscript","type":"JSON","source":"{}"}]})
        self.assertEqual(self.f.mutations,[])
if __name__=="__main__":unittest.main(verbosity=2)
