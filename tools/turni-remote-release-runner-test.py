"""Synthetic boundary tests for the inactive native writer and private journal."""
import copy,json,runpy,time,unittest
from pathlib import Path
here=Path(__file__).parent
m=runpy.run_path(str(here/"turni-remote-release-runner.py"))
F=runpy.run_path(str(here/"turni-remote-release-test.py"))["Fixture"]

class Reader:
    environment="TEST"
    def __init__(self,f):
        self.f=f;self.ids={r:"fixture-"+r for r in m["ROLES"]}
        self.initial=f.initial
        c=f.states["central"]
        did="fixture-deployment"
        pin=m["r"]["hashtext"](did)
        c.deployment_fingerprint=pin;f.initial["central"].deployment_fingerprint=pin
        self.target={"deploymentId":did,"deploymentConfig":{"scriptId":self.ids["central"],"manifestFileName":"appsscript","versionNumber":59},"entryPoints":[]}
    def observe(self,r):return self.f.observe(r)
    def read_version(self,r,v):return self.f.read_version(r,v)
    def _base(self,r):return "https://script.googleapis.com/v1/projects/"+self.ids[r]
    def _target(self,r):assert r=="central";return copy.deepcopy(self.target)
    def _get(self,r,kind,suffix):
        assert r=="central" and kind=="project" and suffix=="/versions"
        return {"versions":[{"scriptId":self.ids[r],"versionNumber":v["version"],"description":v["description"]} for v in self.f.listing]}

class NativeTests(unittest.TestCase):
    def test_exact_central_methods_and_no_replay(self):
        f=F();reader=Reader(f);calls=[];allowed={"phase":None}
        def http(method,url,token,body):
            calls.append((method,url,token,copy.deepcopy(body)))
            assert url.startswith(reader._base("central")+"/")
            if url.endswith("/content"):
                f.states["central"].editor={(x["name"],x["type"]):x["source"] for x in body["files"]}
            elif url.endswith("/versions"):
                f.native[("central",61)]=copy.deepcopy(f.states["central"].editor)
                f.listing.append({"version":61,"description":body["description"]})
                return {"scriptId":reader.ids["central"],"versionNumber":61}
            else:
                assert url.endswith("/deployments/fixture-deployment")
                reader.target["deploymentConfig"]=copy.deepcopy(body["deploymentConfig"])
                f.states["central"].published=copy.deepcopy(f.native[("central",61)])
                f.states["central"].version=61
            return {}
        api=m["Native"](reader,reader.ids,"project","deploy",f.initial,f.backups,f.candidate,lambda phase:phase==allowed["phase"],f.request,http)
        self.assertEqual(api.versions(),f.listing)
        with self.assertRaises(ValueError):api.put_editor(f.candidate)
        self.assertEqual(calls,[])
        allowed["phase"]="editor_intent";api.put_editor(f.candidate)
        self.assertEqual(f.states["central"].editor,f.candidate)
        allowed["phase"]="version_intent"
        with self.assertRaises(ValueError):api.create_version("unbound")
        self.assertEqual(api.create_version(api.marker),61)
        with self.assertRaises(ValueError):api.create_version(api.marker)
        allowed["phase"]="restore_intent";api.put_editor(f.backups["central"])
        allowed["phase"]="pointer_intent";api.publish(61)
        self.assertEqual([x[0] for x in calls],["PUT","POST","PUT","PUT"])
        self.assertEqual([x[2] for x in calls],["project","project","project","deploy"])
        self.assertEqual(f.states["central"].editor,f.initial["central"].editor)
        self.assertEqual(f.states["central"].version,61)
        for role in m["ROLES"][1:]:self.assertEqual(f.states[role],f.initial[role])

class JournalTests(unittest.TestCase):
    def make(self):
        f=F();now=int(time.time()*1000);a={**f.approved,"issued":now-1000,"expires":now+600000}
        J=m["Journal"];state={"text":J.HEADER+"\nCLEARANCE "+json.dumps(a)+"\n","revision":1,"writes":0}
        def http(method,url,token,body):
            if method=="GET":
                return {"documentId":"fixture-doc","title":J.TITLE,"revisionId":str(state["revision"]),"tabs":[{"tabProperties":{"title":"Other","tabId":"old"},"childTabs":[{"tabProperties":{"title":J.TAB,"tabId":"fixture"},"documentTab":{"body":{"content":[{"endIndex":len(state["text"])+1,"paragraph":{"elements":[{"textRun":{"content":state["text"]}}]}}]}}}]}]}
            assert body["writeControl"]["requiredRevisionId"]==str(state["revision"])
            insert=body["requests"][0]["insertText"]
            assert insert["location"]["tabId"]=="fixture"
            state["text"]+=insert["text"];state["revision"]+=1;state["writes"]+=1
            return {}
        return f,m["Journal"]("fixture-doc","token",http,f.plan),state
    def test_private_tab_and_compare_append(self):
        f,j,s=self.make()
        self.assertEqual(j.read(),[])
        e={"sequence":1,"phase":"pause_intent","request":f.request,"fingerprint":f.plan["fingerprint"],"version":None}
        self.assertTrue(j.append([],e))
        self.assertEqual(j.read(),[e]);self.assertEqual(s["writes"],1)
        with self.assertRaisesRegex(ValueError,"journal_changed"):j.append([],e)
        self.assertEqual(s["writes"],1)
        with self.assertRaisesRegex(ValueError,"journal_requires_reconciliation"):j.append([e],e)
    def test_tampered_checkpoint_refused(self):
        f,j,s=self.make()
        e={"sequence":1,"phase":"pause_intent","request":f.request,"fingerprint":f.plan["fingerprint"],"version":None}
        j.append([],e);s["text"]=s["text"].replace("pause_intent","pointer_intent")
        with self.assertRaisesRegex(ValueError,"journal_chain"):j.read()

if __name__=="__main__":unittest.main()
