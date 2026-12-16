"""Synthetic tests of central-only HTTP boundary and private journal."""
import copy,json,runpy,time,unittest
from pathlib import Path
here=Path(__file__).parent
runner=runpy.run_path(str(here/"turni-remote-pointer-runner.py"))
t=runpy.run_path(str(here/"turni-remote-pointer-test.py"))
F=t["Fixture"]
m=runner["m"];r=m["r"]
class Reader:
    environment="TEST"
    def __init__(self,f):
        self.f=f;self.ids={r:"fixture-"+r for r in m["ROLES"]}
        self.target={"deploymentId":"fixture-deploy","deploymentConfig":{"scriptId":self.ids["central"],"manifestFileName":"appsscript","versionNumber":59},"entryPoints":[]}
        s=f.initial["central"];c=f.states["central"]
        c.deployment_fingerprint=s.deployment_fingerprint=r["hashtext"]("fixture-deploy")
        c.deployment_metadata=s.deployment_metadata={"config":{"scriptId":self.ids["central"],"manifestFileName":"appsscript"},"entryPoints":[]}
        # Test-only fingerprint binding.
        prior=r["prepare"](f.initial,f.backups,f.listing[:-1],f.candidate,f.head_candidate,m["old"]["PLAN_COMMIT"])
        m["old"]["FINGERPRINT"]=prior["fingerprint"]
        f.plan=m["prepare"](f.initial,f.backups,f.listing,f.candidate,f.head_candidate,f.native[("central",61)],f.commit)
    def _once(self,role):return self.f.observe(role),self._target(role)
    def _target(self,role):assert role=="central";return copy.deepcopy(self.target)
    def _base(self,role):return "https://script.googleapis.com/v1/projects/"+self.ids[role]
    def read_version(self,role,v):return self.f.read_version(role,v)
    def _get(self,role,kind,suffix):
        assert role=="central" and kind=="project" and suffix=="/versions"
        return {"versions":[{"scriptId":self.ids[role],"versionNumber":v["version"],"description":v["description"]} for v in self.f.listing]}
class Tests(unittest.TestCase):
    def test_adapter_only_one_exact_pointer_put(self):
        f=F();reader=Reader(f);calls=[];allowed=False
        def http(method,url,token,body):
            calls.append((method,url,token,copy.deepcopy(body)))
            reader.target["deploymentConfig"]=copy.deepcopy(body["deploymentConfig"])
            f.states["central"].version=61;f.states["central"].published=copy.deepcopy(f.candidate)
            return copy.deepcopy(reader.target)
        api=runner["Native"](reader,reader.ids,"deploy",f.initial,f.backups,f.candidate,f.plan,lambda a,b:allowed,http)
        self.assertEqual(api.versions(),f.listing)
        self.assertFalse(hasattr(api,"put_editor"));self.assertFalse(hasattr(api,"create_version"))
        with self.assertRaises(ValueError):api.point(59,60)
        with self.assertRaises(ValueError):api.point(59,61)
        self.assertEqual(calls,[])
        allowed=True;api.point(59,61)
        self.assertEqual(len(calls),1)
        self.assertEqual(calls[0][:3],("PUT",reader._base("central")+"/deployments/fixture-deploy","deploy"))
        self.assertEqual(calls[0][3]["deploymentConfig"]["versionNumber"],61)
        with self.assertRaises(ValueError):api.point(61,59)
        self.assertEqual(len(calls),1)
    def test_private_journal_cas_and_chain(self):
        f=F();now=int(time.time()*1000);a={**f.approved,"issued":now-1000,"expires":now+600000}
        J=runner["Journal"];state={"text":J.HEADER+"\nCLEARANCE "+json.dumps(a)+"\n","revision":1,"writes":0}
        def http(method,url,token,body):
            if method=="GET":
                return {"documentId":"fixture-doc","title":J.TITLE,"revisionId":str(state["revision"]),"tabs":[{"tabProperties":{"title":"Other","tabId":"old"},"childTabs":[{"tabProperties":{"title":J.TAB,"tabId":"fixture"},"documentTab":{"body":{"content":[{"endIndex":len(state["text"])+1,"paragraph":{"elements":[{"textRun":{"content":state["text"]}}]}}]}}}]}]}
            assert body["writeControl"]["requiredRevisionId"]==str(state["revision"])
            insert=body["requests"][0]["insertText"]
            assert insert["location"]["tabId"]=="fixture"
            state["text"]+=insert["text"];state["revision"]+=1;state["writes"]+=1
            return {}
        j=J("fixture-doc","token",http,f.plan)
        self.assertEqual(j.read(),[])
        e={"sequence":1,"phase":"pause_intent","request":f.request,"fingerprint":f.plan["fingerprint"]}
        self.assertTrue(j.append([],e));self.assertEqual(j.read(),[e])
        with self.assertRaises(ValueError):j.append([],e)
        self.assertEqual(state["writes"],1)
        state["text"]=state["text"].replace("pause_intent","pointer_intent")
        with self.assertRaises(ValueError):j.read()
if __name__=="__main__":unittest.main()
