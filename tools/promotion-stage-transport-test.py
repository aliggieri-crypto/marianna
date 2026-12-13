"""Synthetic tests for the staging-only transport; no network or credentials."""
import importlib.util
from pathlib import Path
import unittest
import io
import urllib.error
from unittest.mock import patch, Mock

spec=importlib.util.spec_from_file_location("stage_transport",Path(__file__).with_name("promotion-stage-transport.py"))
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
class Tests(unittest.TestCase):
    def setUp(self):
        self.calls=[]
        self.gate=True
        self.ids={r:"synthetic_"+r for r in s.ROLES}
        self.t=s.StageTransport(self.ids,"read","write","deploy",write_gate=lambda r,a:self.gate,request=self.request)
        self.base=s.BASE+self.ids["central"]
    def request(self,*args):
        self.calls.append(args)
        return {}
    def test_exact_read_paths_and_tokens(self):
        for suffix in ("","/content","/content?versionNumber=5"):
            self.t("project","GET",self.base+suffix,None)
        for suffix in ("/deployments","/deployments?pageToken=synthetic","/deployments/synthetic"):
            self.t("deployment","GET",self.base+suffix,None)
        self.assertEqual([x[2] for x in self.calls],["read"]*3+["deploy"]*3)
    def test_never_mutate_deployment(self):
        for method in ("PUT","POST","DELETE","PATCH"):
            for kind in ("project","deployment"):
                with self.assertRaises(ValueError):self.t(kind,method,self.base+"/deployments/synthetic",{})
        self.assertEqual(self.calls,[])
    def test_reject_foreign_host_project_or_query(self):
        for url in ("https://example.invalid/v1/projects/synthetic_central/content",
            self.base.replace("synthetic_central","foreign")+"/content",
            self.base+"/content?versionNumber=5&versionNumber=6",
            self.base+"/content?other=x",self.base+"/content#fragment",
            self.base+"/content/../deployments",self.base+"/content?versionNumber=-1"):
            with self.assertRaises(ValueError):self.t("project","GET",url,None)
        self.assertEqual(self.calls,[])
    def test_stage_writes_only_after_gate(self):
        v={"description":"Marianna coordinated pre-release backup"}
        c={"files":[{"name":"appsscript","type":"JSON","source":"{}"}]}
        self.gate=False
        for method,path,body in (("POST","/versions",v),("PUT","/content",c)):
            with self.assertRaisesRegex(ValueError,"stage_write_not_authorized"):self.t("project",method,self.base+path,body)
        self.assertEqual(self.calls,[])
        self.gate=True
        self.t("project","POST",self.base+"/versions",v)
        self.t("project","PUT",self.base+"/content",c)
        self.assertEqual([x[2] for x in self.calls],["write","write"])
    def test_reject_wrong_write_bodies(self):
        for body in ({},{"description":"publish"}, {"description":"Marianna coordinated reviewed candidate","extra":True}):
            with self.assertRaises(ValueError):self.t("project","POST",self.base+"/versions",body)
        for body in ({"files":[]},{"files":[{"name":"Code","type":"SERVER_JS","source":"x"}]},
            {"files":[{"name":"appsscript","type":"JSON","source":"{}"}]*2},
            {"files":[{"name":"appsscript","type":"JSON","source":"{}","extra":"x"}]}):
            with self.assertRaises(ValueError):self.t("project","PUT",self.base+"/content",body)
        self.assertEqual(self.calls,[])
    def test_no_retry_after_transport_failure(self):
        def fail(*args):
            self.calls.append(args)
            raise TimeoutError("uncertain")
        self.t.request=fail
        with self.assertRaises(TimeoutError):self.t("project","POST",self.base+"/versions",{"description":"Marianna coordinated pre-release backup"})
        self.assertEqual(len(self.calls),1)
    def test_http_only_retries_transient_get(self):
        for method in ("GET","POST","PUT"):
            opener=Mock()
            opener.open.side_effect=[urllib.error.HTTPError(self.base,429,"",{},None),
                                     io.BytesIO(b'{"ok":true}')]
            with patch.object(s.urllib.request,"build_opener",return_value=opener),patch.object(s.time,"sleep"):
                if method=="GET":
                    self.assertEqual(s.http(method,self.base,"synthetic",None),{"ok":True})
                    self.assertEqual(opener.open.call_count,2)
                else:
                    with self.assertRaises(urllib.error.HTTPError):s.http(method,self.base,"synthetic",{})
                    self.assertEqual(opener.open.call_count,1)
    def test_read_retries_are_bounded_and_do_not_retry_denials(self):
        for code,count in ((429,4),(403,1)):
            opener=Mock()
            opener.open.side_effect=urllib.error.HTTPError(self.base,code,"",{},None)
            with patch.object(s.urllib.request,"build_opener",return_value=opener),patch.object(s.time,"sleep"):
                with self.assertRaises(urllib.error.HTTPError):s.http("GET",self.base,"synthetic",None)
            self.assertEqual(opener.open.call_count,count)
    def test_redirect_denied(self):
        with self.assertRaisesRegex(ValueError,"redirect_blocked"):s.NoRedirect().redirect_request(None,None,302,"",{},"https://other.invalid")

if __name__=="__main__":unittest.main(verbosity=2)
