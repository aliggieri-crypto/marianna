import importlib.util
import pathlib
import unittest
import hashlib
import json
from unittest.mock import patch

spec=importlib.util.spec_from_file_location("transport",pathlib.Path(__file__).with_name("notification-maintenance-transport.py"))
t=importlib.util.module_from_spec(spec);spec.loader.exec_module(t)
DID="synthetic_test_deployment"
SID="synthetic_script"
URL="https://script.google.com/macros/s/"+DID+"/exec"
REDIR="https://script.googleusercontent.com/macros/echo?user_content_key=synthetic_key&lib=synthetic_lib"
MSG={"environment":"TEST","action":"maintenanceNotificationsV1","signature":"synthetic"}
def target():
    return {"deploymentId":DID,"deploymentConfig":{"scriptId":SID,"versionNumber":1},
            "entryPoints":[{"entryPointType":"WEB_APP","webApp":{"url":URL}}]}
class Tests(unittest.TestCase):
    def setUp(self):
        self.pin=patch.object(t,"TEST_PIN",hashlib.sha256(DID.encode()).hexdigest())
        self.pin.start();self.addCleanup(self.pin.stop)
    def transport(self,request):
        return t.Transport(target(),SID,1,request=request)
    def test_content_service_response_only_get(self):
        calls=[]
        def request(method,url,body):
            calls.append((method,url,body))
            if method=="POST":return 302,REDIR,"",b""
            return 200,None,"application/json",b'{"ok":true}'
        self.assertEqual(self.transport(request)(MSG),{"ok":True})
        self.assertEqual(calls,[("POST",URL,json.dumps(MSG,separators=(",",":")).encode()),("GET",REDIR,None)])
    def test_direct_json(self):
        self.assertEqual(self.transport(lambda *a:(200,None,"application/json",b'{"ok":true}'))(MSG),{"ok":True})
    def test_target_identity_version_url(self):
        for kind in ("pin","project","version","url","ambiguity"):
            d=target()
            if kind=="pin":d["deploymentId"]="other"
            if kind=="project":d["deploymentConfig"]["scriptId"]="other"
            if kind=="version":d["deploymentConfig"]["versionNumber"]=2
            if kind=="url":d["entryPoints"][0]["webApp"]["url"]=URL+"?x=1"
            if kind=="ambiguity":d["entryPoints"]*=2
            with self.assertRaises(ValueError):t.Transport(d,SID,1,request=lambda *a:self.fail())
    def test_no_forward_to_untrusted_redirects(self):
        for url in ("https://example.invalid/",REDIR.replace("https:","http:"),REDIR.replace("script.googleusercontent.com","script.googleusercontent.com.example.invalid"),
                    REDIR.replace("/macros/echo","/other"),REDIR+"&secret=1",REDIR+"#fragment",REDIR.replace("lib=","lib=x&lib="),
                    REDIR.replace("https://","https://user@"),REDIR.replace("synthetic_key","a%0Ab")):
            calls=[]
            def request(*args):calls.append(args);return 302,url,"",b""
            with self.assertRaises(ValueError):self.transport(request)(MSG)
            self.assertEqual(len(calls),1)
    def test_no_mutating_redirect_or_second_redirect(self):
        for code in (301,307,308,429,500):
            calls=[]
            def request(*a):calls.append(a);return code,REDIR,"",b""
            with self.assertRaises(ValueError):self.transport(request)(MSG)
            self.assertEqual(len(calls),1)
        calls=[]
        def request(*a):calls.append(a);return 303,REDIR,"",b""
        with self.assertRaises(ValueError):self.transport(request)(MSG)
        self.assertEqual([x[0] for x in calls],["POST","GET"])
    def test_timeout_not_retried(self):
        calls=[]
        def request(*a):calls.append(a);raise TimeoutError()
        with self.assertRaises(TimeoutError):self.transport(request)(MSG)
        self.assertEqual(len(calls),1)
    def test_response_bounds_and_type(self):
        for mime,data in (("text/html",b"login"),("application/json",b"x"*8193),("application/json",b"[]"),("application/json",b"{")):
            with self.assertRaises(ValueError):self.transport(lambda *a:(200,None,mime,data))(MSG)
    def test_prod_message_blocked(self):
        with self.assertRaises(ValueError):self.transport(lambda *a:self.fail())({**MSG,"environment":"PROD"})

if __name__=="__main__":unittest.main(verbosity=2)
