"""Synthetic only; no Google credentials, network or real data."""
import copy,json,runpy,time,unittest
from pathlib import Path
from types import SimpleNamespace
m=runpy.run_path(str(Path(__file__).with_name("turni-peripheral-owner-diagnostic.py")))
roles=m["ROLES"];V=m["VERSIONS"];B=m["BACKUPS"];digest=m["source_digest"];meta=m["metadata_digest"];h=m["hashtext"]
request="a"*32;commit="b"*40
class Fixture:
    def __init__(self):
        now=int(time.time()*1000)
        self.approval={"environment":"TEST","operation":"TEMPORARY_PERIPHERAL_OWNER_DIAGNOSTIC","request":request,"commit":commit,"owner":"owner@example.invalid","issued":now-1000,"installUntil":now+3600000,"versions":V,"backups":B,"restoreAllowed":True}
        self.text=m["HEADER"]+"\nCLEARANCE "+m["canonical"](self.approval)+"\n";self.revision=1;self.writes=[]
        self.original={r:{("appsscript","JSON"):"{}",("Codice","SERVER_JS"):"function fixture(){} // è"} for r in roles}
        self.states={r:SimpleNamespace(project_fingerprint=h(r+"p"),deployment_fingerprint=h(r+"d"),deployment_metadata={"fixture":r},version=V[r],published=copy.deepcopy(self.original[r]),editor=copy.deepcopy(self.original[r])) for r in roles}
        self.plans={}
        for r in roles:
            p,temp=m["make_plan"](self.states[r],self.original[r],r,self.approval["owner"],"fixture-archive",request,commit,now)
            self.plans[r]=(p,temp)
        self.journal=m["Journal"]("fixture-doc","fixture-token",self.http,request,commit)
        self.journal.read()
    def http(self,method,url,token,body):
        assert token=="fixture-token"
        if method=="GET":
            assert url.startswith("https://docs.googleapis.com/v1/documents/fixture-doc?")
            return {"documentId":"fixture-doc","title":m["TITLE"],"revisionId":str(self.revision),"tabs":[{"tabProperties":{"title":"Old journal","tabId":"old"},"childTabs":[{"tabProperties":{"title":m["TAB"],"tabId":"diagnostic"},"documentTab":{"body":{"content":[{"endIndex":len(self.text)+1,"paragraph":{"elements":[{"textRun":{"content":self.text}}]}}]}}}]}]}
        assert url=="https://docs.googleapis.com/v1/documents/fixture-doc:batchUpdate"
        assert body["writeControl"]["requiredRevisionId"]==str(self.revision)
        req=body["requests"][0]["insertText"]
        assert req["endOfSegmentLocation"]["tabId"]=="diagnostic"
        self.text+=req["text"];self.revision+=1;return {}
    def observe(self,r):return copy.deepcopy(self.states[r])
    def read_version(self,r,v):
        assert v==B[r];return copy.deepcopy(self.original[r])
    def put(self,r,files):
        self.writes.append(r);self.states[r].editor=copy.deepcopy(files)
    def install(self,r,records,put=None):
        p,t=self.plans[r]
        return m["install_one"](self,self.journal,records,r,p,t,"https://script.google.com/home/projects/fixture-"+r+"/edit",put or self.put)
class Tests(unittest.TestCase):
    def test_exact_three_install_restore(self):
        f=Fixture();records=[]
        for r in roles:records=f.install(r,records)
        self.assertEqual(len(records),6);self.assertEqual(f.writes,list(roles))
        records=m["restore_all"](f,f.journal,records,f.put)
        self.assertEqual(len(records),12);self.assertEqual(f.writes,list(roles)+list(reversed(roles)))
        self.assertEqual(f.journal.read()[0],records)
        for r in roles:self.assertEqual(f.states[r].editor,f.original[r]);self.assertEqual(f.states[r].version,V[r])
        m["restore_all"](f,f.journal,records,f.put);self.assertEqual(len(f.writes),6)
    def test_lost_response_reconciled_without_replay(self):
        f=Fixture()
        def lost(r,files):f.put(r,files);raise TimeoutError()
        records=f.install("admin",[],lost)
        self.assertEqual(len(records),2);self.assertEqual(f.writes,["admin"])
        records=m["restore_all"](f,f.journal,records,lost)
        self.assertEqual(len(records),4);self.assertEqual(f.writes,["admin","admin"])
    def test_install_not_applied_no_retry(self):
        f=Fixture()
        with self.assertRaisesRegex(ValueError,"install_readback_unconfirmed"):f.install("admin",[],lambda *_:None)
        records=f.journal.read()[0];self.assertEqual(len(records),1)
        m["restore_all"](f,f.journal,records,f.put);self.assertEqual(f.writes,[])
    def test_restore_drift_refuses_overwrite(self):
        f=Fixture();records=f.install("admin",[])
        f.states["admin"].editor[("Codice","SERVER_JS")]="changed"
        with self.assertRaisesRegex(ValueError,"restore_unknown_state"):m["restore_all"](f,f.journal,records,f.put)
        self.assertEqual(len(f.writes),1)
    def test_restore_pending_no_replay(self):
        f=Fixture();records=f.install("admin",[])
        with self.assertRaisesRegex(ValueError,"restore_readback_unconfirmed"):m["restore_all"](f,f.journal,records,lambda *_:None)
        with self.assertRaisesRegex(ValueError,"restore_attempt_pending_no_replay"):m["restore_all"](f,f.journal,f.journal.read()[0],f.put)
        self.assertEqual(len(f.writes),1)
    def test_central_excluded_from_all_mutations(self):
        f=Fixture()
        self.assertEqual(roles,("admin","personal","staff"))
        self.assertEqual(V,{"admin":82,"personal":75,"staff":35})
        self.assertEqual(B,{"admin":82,"personal":75,"staff":37})
        now=int(time.time()*1000)
        with self.assertRaisesRegex(ValueError,"approval_versions"):
            m["approval_check"]({**f.approval,"versions":{**V,"central":59}},request,commit,now,True)
        p,t=f.plans["admin"]
        with self.assertRaisesRegex(ValueError,"unexpected_role"):
            m["install_one"](f,f.journal,[],"central",p,t,"fixture",f.put)
        with self.assertRaisesRegex(ValueError,"unexpected_role"):
            m["restore_all"](f,f.journal,[{"role":"central"}],f.put)
        self.assertEqual(f.writes,[])
    def test_wrong_approval_and_pointer(self):
        f=Fixture()
        with self.assertRaisesRegex(ValueError,"approval_scope"):m["approval_check"]({**f.approval,"environment":"PROD"},request,commit,int(time.time()*1000),True)
        f.states["admin"].version=8
        with self.assertRaisesRegex(ValueError,"preinstall_drift"):f.install("admin",[])
        self.assertEqual(f.writes,[])
if __name__=="__main__":unittest.main()
