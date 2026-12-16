"""Narrow transport for authorized preparation only.

No executable entrypoint. A future caller must provide the independently
verified maintenance/configuration gates and the durable journal callback.
The deployment credential is used exclusively for GET; deployment mutations,
other hosts, redirects, property/schema changes and automatic retries are denied.
"""
import json
import re
import urllib.parse
import urllib.request
import urllib.error
import time

HOST="script.googleapis.com"
BASE="https://"+HOST+"/v1/projects/"
ROLES={"central","admin","personal","staff"}

def require(ok,code):
    if not ok: raise ValueError(code)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        raise ValueError("redirect_blocked")

def http(method,url,token,body):
    headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"}
    data=None if body is None else json.dumps(body,separators=(",",":")).encode()
    opener=urllib.request.build_opener(NoRedirect())
    # Only idempotent reads may be retried. Cadence limits bursts of repeated
    # state verification calls; an unsuccessful mutation always stops.
    for delay in ((1.2,4,10,20) if method=="GET" else (0,)):
        if delay: time.sleep(delay)
        try:
            with opener.open(urllib.request.Request(url,method=method,headers=headers,data=data),timeout=30) as res:
                return json.load(res)
        except (urllib.error.URLError,TimeoutError) as exc:
            if method!="GET" or delay==20 or (isinstance(exc,urllib.error.HTTPError) and exc.code not in (429,500,502,503,504)):
                raise

class StageTransport:
    def __init__(self,ids,read,write,deploy,*,write_gate,request=http,allow_large_inventory=False):
        require(type(ids) is dict and set(ids)==ROLES and len(set(ids.values()))==4,"invalid_projects")
        require(all(type(s) is str and re.fullmatch(r"[A-Za-z0-9_-]+",s) for s in ids.values()),"invalid_project_id")
        require(all(type(x) is str and x and not any(c.isspace() for c in x) for x in (read,write,deploy)),"invalid_credential")
        require(callable(write_gate),"missing_gate")
        self.ids=dict(ids)
        self.tokens={"read":read,"write":write,"deploy":deploy}
        self.write_gate=write_gate
        self.request=request
        require(type(allow_large_inventory) is bool,"invalid_inventory_mode")
        self.allow_large_inventory=allow_large_inventory

    def __call__(self,kind,method,url,body):
        parsed=urllib.parse.urlsplit(url)
        require(parsed.scheme=="https" and parsed.netloc==HOST and not parsed.fragment,"invalid_destination")
        match=re.fullmatch(r"/v1/projects/([A-Za-z0-9_-]+)(/.*)?",parsed.path)
        require(match is not None and match[1] in self.ids.values(),"unknown_project")
        role=next(r for r,s in self.ids.items() if s==match[1])
        suffix=match[2] or ""
        query=urllib.parse.parse_qs(parsed.query,strict_parsing=True) if parsed.query else {}
        require(all(len(v)==1 for v in query.values()),"invalid_query")
        if method=="GET":
            require(body is None,"unexpected_read_body")
            if kind=="deployment":
                allowed=(suffix=="/deployments" and (not query or set(query)=={"pageToken"})) or (
                    re.fullmatch(r"/deployments/[A-Za-z0-9_-]+",suffix) and not query)
                require(allowed,"deployment_read_not_allowed")
                token="deploy"
            else:
                require(kind=="project","invalid_kind")
                allowed=(suffix=="" and not query) or (suffix=="/content" and (
                    not query or (set(query)=={"versionNumber"} and re.fullmatch(r"[1-9][0-9]*",query["versionNumber"][0])))) or (suffix=="/versions" and (not query or set(query)=={"pageToken"} or (
                    self.allow_large_inventory and set(query) in ({"pageSize"},{"pageSize","pageToken"}) and query["pageSize"]==["100"])))
                require(allowed,"project_read_not_allowed")
                token="read"
        else:
            require(kind=="project" and not query,"mutation_forbidden")
            if method=="POST" and suffix=="/versions":
                require(type(body) is dict and set(body)=={"description"} and body["description"] in (
                    "Marianna coordinated pre-release backup","Marianna coordinated reviewed candidate"),"invalid_version_body")
                action="version"
            elif method=="PUT" and suffix=="/content":
                require(type(body) is dict and set(body)=={"files"} and type(body["files"]) is list and body["files"],"invalid_content_body")
                keys=set()
                for f in body["files"]:
                    require(type(f) is dict and set(f)=={"name","type","source"} and
                        type(f["name"]) is str and f["name"] and f["type"] in ("JSON","SERVER_JS","HTML") and
                        type(f["source"]) is str,"invalid_source")
                    k=(f["name"],f["type"])
                    require(k not in keys,"duplicate_source")
                    keys.add(k)
                require(("appsscript","JSON") in keys,"manifest_missing")
                action="editor"
            else:
                raise ValueError("mutation_forbidden")
            # Must independently verify current gates and persisted checkpoint.
            require(self.write_gate(role,action) is True,"stage_write_not_authorized")
            token="write"
        return self.request(method,url,self.tokens[token],body)
