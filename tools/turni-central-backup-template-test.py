"""Offline regression for the inactive, single-snapshot TEST template."""
import contextlib
import copy
import io
import os
from pathlib import Path
import runpy
import types
import unittest
from unittest.mock import patch
import urllib.error
import yaml

TEMPLATE=Path(__file__).with_name("turni-central-backup.template.yml")
MARKER="Marianna TEST backup editor centrale pre-turni 2026-12-16"
def require(ok,code):
    if not ok: raise ValueError(code)

class Fixture:
    def __init__(self):
        self.ids={r:"fixture-"+r for r in ("central","admin","personal","staff")}
        self.base="https://script.googleapis.com/v1/projects/"+self.ids["central"]
        self.web={"fixture":"web"};self.head={"fixture":"head"}
        self.snapshot=types.SimpleNamespace(version=59,published=self.web,editor=self.head)
        self.versions=[{"versionNumber":58},{"versionNumber":59}]
        self.posts=[];self.reads=0;self.uncertain=False;self.bad_content=False;self.drift=False
        self.env={"ID_"+r.upper():v for r,v in self.ids.items()}
        self.adapter=types.SimpleNamespace(observe=self.observe,read_version=self.read_version)
        self.i=types.SimpleNamespace(oauth=lambda *_:"fixture-token",SCOPES={"TEST":[]},DEPLOY_SCOPE=[],digest=lambda x:"web-digest" if x==self.web else "head-digest" if x==self.head else "other",api_get=self.get)
        self.a=types.SimpleNamespace(ROLES=tuple(self.ids),GoogleAdapter=self.make_adapter)
        self.boot=types.SimpleNamespace(WEB_DIGEST="web-digest",NEXT_HEAD_DIGEST="head-digest")
    def make_adapter(self,env,ids,request):
        require(env=="TEST" and ids==self.ids,"test_only")
        return self.adapter
    def observe(self,role):
        require(role=="central","wrong_role")
        self.reads+=1
        if self.drift and self.reads>=2:return types.SimpleNamespace(version=60,published=self.web,editor=self.head)
        return copy.deepcopy(self.snapshot)
    def read_version(self,role,version):
        require(role=="central","wrong_role")
        if version in (55,58):return {"fixture":"backup"+str(version)}
        if version==60:return {"fixture":"bad"} if self.bad_content else self.head
        raise ValueError("unexpected_version")
    def reconciliation(self,b55,b58,web,head):
        require(b55=={"fixture":"backup55"} and b58=={"fixture":"backup58"} and web==self.web and head==self.head,"bad_reconstruction")
    def get(self,url,token):
        require(token=="fixture-token","wrong_token")
        if url==self.base+"/versions":return {"versions":copy.deepcopy(self.versions)}
        if url==self.base+"/versions/60":return {"versionNumber":60,"description":MARKER}
        raise ValueError("unexpected_get")
    def post(self,method,url,token,body):
        self.posts.append((method,url,body))
        require(method=="POST" and url==self.base+"/versions" and token=="fixture-token" and body=={"description":MARKER},"unexpected_mutation")
        if self.uncertain:raise urllib.error.HTTPError(url,503,"fixture",{},None)
        return {"scriptId":self.ids["central"],"versionNumber":60}
    def load(self,file):
        if file=="tools/test-editor-delta-review.py":return {"a":self.a,"i":self.i,"require":require}
        if file=="tools/promotion-stage-transport.py":return {"http":self.post}
        if file=="tools/test-release-materializer.py":return {"boot":self.boot,"reconciliation":self.reconciliation}
        raise ValueError("unexpected_module")

class BackupTemplate(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        doc=yaml.safe_load(TEMPLATE.read_text())
        cls.doc=doc
        shell=doc["jobs"]["snapshot"]["steps"][-1]["run"]
        prefix="python3 - <<'PY'\n"
        assert shell.startswith(prefix) and shell.rstrip().endswith("\nPY")
        cls.code=compile(shell[len(prefix):shell.rfind("\nPY")],str(TEMPLATE),"exec")
    def run_fixture(self,x):
        with patch.object(runpy,"run_path",x.load),patch.dict(os.environ,x.env,clear=True),contextlib.redirect_stdout(io.StringIO()) as out:
            try:exec(self.code,{})
            except SystemExit as exc:return exc.code,out.getvalue()
        return 0,out.getvalue()
    def test_exact_snapshot_only(self):
        self.assertEqual(self.doc["permissions"],{"contents":"read"})
        x=Fixture();code,out=self.run_fixture(x)
        self.assertEqual(code,0);self.assertEqual(len(x.posts),1);self.assertIn("CENTRAL_BACKUP_VERIFIED 60",out)
    def test_marker_and_inventory_and_drift_stop_before_post(self):
        for mode in ("marker","inventory","drift"):
            x=Fixture()
            if mode=="marker":x.versions[0]["description"]=MARKER
            if mode=="inventory":x.versions.append({"versionNumber":60})
            if mode=="drift":x.drift=True
            code,out=self.run_fixture(x)
            self.assertEqual(code,1,mode);self.assertEqual(x.posts,[],mode);self.assertIn("CENTRAL_BACKUP_STOP",out)
    def test_uncertain_or_bad_readback_never_retries(self):
        for mode in ("uncertain","bad_content"):
            x=Fixture();setattr(x,mode,True)
            code,out=self.run_fixture(x)
            self.assertEqual(code,1);self.assertEqual(len(x.posts),1);self.assertIn("no automatic retry",out)
if __name__=="__main__":unittest.main()
