"""Narrow HTTPS transport for the existing TEST bridge.
No live entrypoint; target metadata must come from verified Apps Script API reads.
ContentService redirects retrieve the response, never resubmit a command.
"""
import hashlib
import json
import re
import urllib.parse
import urllib.request
import urllib.error

TEST_PIN="76605ad0ba895b5738bf6fcb0c06c8400015d3ffc2060e94310e4899ed538d93"
MAX_RESPONSE=8192

def require(ok,reason):
    if not ok: raise ValueError(reason)

def verified_url(target,script_id,version):
    require(type(target) is dict and type(version) is int and version>0,"invalid_target")
    did=target.get("deploymentId")
    require(type(did) is str and re.fullmatch(r"[A-Za-z0-9_-]+",did) and
            hashlib.sha256(did.encode()).hexdigest()==TEST_PIN,"wrong_test_deployment")
    cfg=target.get("deploymentConfig",{})
    require(cfg.get("scriptId")==script_id and cfg.get("versionNumber")==version,"target_drift")
    apps=[e.get("webApp",{}) for e in target.get("entryPoints",[]) if e.get("entryPointType")=="WEB_APP"]
    require(len(apps)==1,"ambiguous_web_app")
    url="https://script.google.com/macros/s/"+did+"/exec"
    require(apps[0].get("url")==url,"unexpected_web_app_url")
    return url

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        return None

def http(method,url,body):
    headers={"Accept":"application/json"}
    if body is not None:headers["Content-Type"]="application/json"
    req=urllib.request.Request(url,data=body,headers=headers,method=method)
    opener=urllib.request.build_opener(NoRedirect())
    try:
        with opener.open(req,timeout=25) as res:
            return res.status,res.headers.get("Location"),res.headers.get_content_type(),res.read(MAX_RESPONSE+1)
    except urllib.error.HTTPError as e:
        # Never log exception strings containing URLs or server responses.
        status=e.code
        try:return status,e.headers.get("Location"),"",b""
        finally:e.close()

def validate_redirect(location):
    require(type(location) is str and len(location)<=4096 and not any(ord(c)<33 or ord(c)>126 for c in location),"invalid_redirect")
    p=urllib.parse.urlsplit(location)
    require(p.scheme=="https" and p.netloc=="script.googleusercontent.com" and p.path=="/macros/echo" and not p.fragment,"redirect_destination_forbidden")
    try:q=urllib.parse.parse_qs(p.query,strict_parsing=True)
    except ValueError:raise ValueError("invalid_redirect_query") from None
    require(set(q)=={"user_content_key","lib"} and all(len(v)==1 and re.fullmatch(r"[A-Za-z0-9_-]+",v[0]) for v in q.values()),"invalid_redirect_query")
    return location

class Transport:
    def __init__(self,target,script_id,version,*,request=http):
        self.url=verified_url(target,script_id,version)
        self.request=request

    def __call__(self,message):
        require(type(message) is dict and message.get("environment")=="TEST" and message.get("action")=="maintenanceNotificationsV1","invalid_maintenance_message")
        body=json.dumps(message,separators=(",",":"),ensure_ascii=True).encode()
        require(len(body)<=4096,"request_too_large")
        status,location,mime,data=self.request("POST",self.url,body)
        if status in (302,303):
            # One GET only: no signature, body, Authorization or other credentials
            # from the POST are forwarded. No second redirect and no POST retry.
            status,location,mime,data=self.request("GET",validate_redirect(location),None)
        require(status==200 and mime=="application/json" and type(data) is bytes and len(data)<=MAX_RESPONSE,"maintenance_http_unconfirmed")
        try:result=json.loads(data)
        except (ValueError,UnicodeError):raise ValueError("invalid_response_json") from None
        require(type(result) is dict,"invalid_response_json")
        return result
