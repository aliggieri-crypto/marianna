"""Single-attempt Google transports. No credential acquisition or CLI.
Only injected access tokens, exact hosts, no redirects and no retry.
"""
import json
import re
import urllib.parse
import urllib.request

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        raise ValueError("redirect_blocked")

def require(ok,reason):
    if not ok: raise ValueError(reason)

def once(method,url,token,body,*,opener=None):
    p=urllib.parse.urlsplit(url)
    require(p.scheme=="https" and p.netloc in ("script.googleapis.com","docs.googleapis.com") and not p.fragment,"invalid_destination")
    require(method in ("GET","POST","PUT") and (body is None)==(method=="GET"),"invalid_method_body")
    require(type(token) is str and bool(token) and not any(c.isspace() for c in token),"invalid_token")
    if p.netloc=="script.googleapis.com":
        require(re.fullmatch(r"/v1/projects/[A-Za-z0-9_-]+(?:/content|/versions|/deployments(?:/[A-Za-z0-9_-]+)?)?",p.path) is not None,"invalid_script_path")
    else:
        require(not p.query and re.fullmatch(r"/v1/documents/[A-Za-z0-9_-]+(?::batchUpdate)?",p.path) is not None,"invalid_docs_path")
        require((method=="GET" and not p.path.endswith(":batchUpdate")) or (method=="POST" and p.path.endswith(":batchUpdate")),"invalid_docs_method")
    data=None if body is None else json.dumps(body,separators=(",",":")).encode()
    req=urllib.request.Request(url,method=method,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"},data=data)
    transport=opener if opener is not None else urllib.request.build_opener(NoRedirect())
    with transport.open(req,timeout=30) as res:
        require(res.geturl()==url,"response_url_changed")
        result=json.load(res)
        require(type(result) is dict,"invalid_response")
        return result

def docs_transport(doc_id,token,*,http=once):
    require(type(doc_id) is str and re.fullmatch(r"[A-Za-z0-9_-]+",doc_id) is not None,"invalid_document")
    base="https://docs.googleapis.com/v1/documents/"+doc_id
    def request(method,body):
        require((method=="GET" and body is None) or (method=="POST" and type(body) is dict and set(body)=={"writeControl","requests"}),"invalid_journal_request")
        if method=="POST":
            require(type(body["writeControl"]) is dict and set(body["writeControl"])=={"requiredRevisionId"} and bool(body["writeControl"]["requiredRevisionId"]),"missing_revision")
            require(type(body["requests"]) is list and len(body["requests"])==1 and set(body["requests"][0])=={"insertText"},"only_append")
        return http(method,base if method=="GET" else base+":batchUpdate",token,body)
    return request
