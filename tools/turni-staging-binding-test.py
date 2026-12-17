import copy
import json
from pathlib import Path
import runpy
import unittest

B=runpy.run_path(str(Path(__file__).with_name("turni-staging-binding.py")))
F=runpy.run_path(str(Path(__file__).with_name("turni-staging-native-test.py")))
class Docs:
    def __init__(self,approval):
        self.rev=1;self.lines=B["HEADER"]+"\nCLEARANCE "+json.dumps(approval)+"\n";self.posts=0
    def http(self,method,url,token,body):
        self.assert_route(url,method)
        if method=="GET":
            return {"documentId":"synthetic_doc","title":B["TITLE"],"revisionId":str(self.rev),"tabs":[{"tabProperties":{"tabId":"t.stage","title":"Staging turni TEST synthetic"},"documentTab":{"body":{"content":[{"paragraph":{"elements":[{"textRun":{"content":self.lines}}]}}]}}}]}
        assert body["writeControl"]["requiredRevisionId"]==str(self.rev)
        ins=body["requests"][0]["insertText"]
        assert ins["endOfSegmentLocation"]=={"tabId":"t.stage"}
        self.posts+=1;self.rev+=1;self.lines+=ins["text"]
        return {}
    def assert_route(self,url,method):
        assert url=="https://docs.googleapis.com/v1/documents/synthetic_doc"+("?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS" if method=="GET" else ":batchUpdate")
class Controller:
    def __init__(self,g):self.g=g;self.actions=[];self.paused=False
    def status(self):
        return copy.deepcopy(self.g["guard"]) if self.paused else {"state":"RUNNING_IDLE","request":None,"expires":None,"expired":False,"active":None,"quiescent":False}
    def pause(self,request,expires):
        assert request==self.g["request"] and expires==self.g["guard"]["expires"]
        self.actions.append("pause");self.paused=True;return self.status()
    def resume(self,request):
        assert request==self.g["request"]
        self.actions.append("resume");self.paused=False;return self.status()
def fixture(stage_role=None):
    r,n,g=F["fixture"](stage_role)
    a=B["binding"](n.plan,900,2000);d=Docs(a)
    j=B["Journal"]("synthetic_doc","t.stage","Staging turni TEST synthetic","synthetic",d.http,n.plan,a,"1",clock=lambda:1000)
    ctl=Controller(g)
    ev={"archive":{"environment":"TEST","width":22,"headerVerified":True,"backupVerified":True,"fingerprint":g["archive"],"legacyDigest":g["legacyDigest"]},"configuration":g["configuration"]}
    return r,n,j,d,ctl,ev
class Tests(unittest.TestCase):
    def run_stage(self,n,j,ctl,ev,ready=True):
        return B["execute_bound"](n,j,ctl,lambda:copy.deepcopy(ev),lambda _:ready,clock=lambda:1000,sleep=lambda _:None)
    def test_controlled_stage_and_resume(self):
        r,n,j,d,ctl,ev=fixture()
        self.assertEqual(self.run_stage(n,j,ctl,ev)["state"],"RUNNING_IDLE")
        self.assertEqual(ctl.actions,["pause","resume"])
        self.assertEqual(len(r.calls),12);self.assertEqual(d.posts,38)
        self.assertEqual(len(j.read()),32)
    def test_single_role_window_resumes_without_publishing(self):
        r,n,j,d,ctl,ev=fixture("admin")
        self.assertEqual(self.run_stage(n,j,ctl,ev)["state"],"RUNNING_IDLE")
        self.assertEqual(ctl.actions,["pause","resume"])
        self.assertEqual(len(j.read()),8)
        self.assertEqual(d.posts,14)
        self.assertEqual(r.observations-4,31)
        self.assertEqual(r.calls,[("admin","PUT","content"),("admin","POST","versions"),("admin","PUT","content")])
    def test_no_pause_without_recovery_or_valid_evidence(self):
        r,n,j,d,ctl,ev=fixture()
        with self.assertRaises(ValueError):self.run_stage(n,j,ctl,ev,False)
        ev["archive"]["backupVerified"]=False
        with self.assertRaises(ValueError):self.run_stage(n,j,ctl,ev)
        self.assertEqual(ctl.actions,[]);self.assertEqual(d.posts,0)
    def test_uncertain_write_stops_and_does_not_resume_or_replay(self):
        r,n,j,d,ctl,ev=fixture()
        original=n.http
        def uncertain(*args):
            original(*args);raise OSError("uncertain")
        n.http=uncertain
        with self.assertRaises(OSError):self.run_stage(n,j,ctl,ev)
        self.assertEqual(ctl.actions,["pause"]);self.assertEqual(len(r.calls),1)
        self.assertEqual(len(j.read()),1)
        with self.assertRaises(ValueError):self.run_stage(n,j,ctl,ev)
        self.assertEqual(len(r.calls),1)
    def test_initial_revision_and_clearance_block(self):
        r,n,j,d,ctl,ev=fixture();d.rev+=1
        with self.assertRaises(ValueError):self.run_stage(n,j,ctl,ev)
        self.assertEqual(ctl.actions,[])
        j.approved["fingerprint"]="f"*64
        with self.assertRaises(ValueError):j.read()
    def test_lost_journal_response_never_replayed(self):
        r,n,j,d,ctl,ev=fixture()
        orig=j.http
        def lose(method,*args):
            result=orig(method,*args)
            if method=="POST":raise OSError("uncertain")
            return result
        j.http=lose
        with self.assertRaises(OSError):self.run_stage(n,j,ctl,ev)
        self.assertEqual(d.posts,1);self.assertEqual(ctl.actions,[])
        with self.assertRaises(ValueError):self.run_stage(n,j,ctl,ev)
        self.assertEqual(d.posts,1)
    def test_independent_final_review_detects_drift_after_last_checkpoint(self):
        r,n,j,d,ctl,ev=fixture("admin")
        original=j.append
        def append(expected,entry):
            result=original(expected,entry)
            if entry["kind"]=="VERIFIED" and entry["seq"]==8:
                r.snapshots["staff"].editor[("Codice","SERVER_JS")]="drift"
            return result
        j.append=append
        with self.assertRaises(ValueError):self.run_stage(n,j,ctl,ev)
        self.assertEqual(ctl.actions,["pause"])
        self.assertEqual(len(r.calls),3)
        self.assertEqual(len(j.read()),8)
        self.assertEqual(d.posts,11)
    def test_independent_final_review_detects_drift_before_resume(self):
        r,n,j,d,ctl,ev=fixture("admin")
        original=j.phase
        def phase(name):
            result=original(name)
            if name=="publication_verified":
                r.snapshots["staff"].editor[("Codice","SERVER_JS")]="drift"
            return result
        j.phase=phase
        with self.assertRaises(ValueError):self.run_stage(n,j,ctl,ev)
        self.assertEqual(ctl.actions,["pause"])
        self.assertEqual(len(r.calls),3)
        self.assertEqual(d.posts,12)
if __name__=="__main__":unittest.main()
