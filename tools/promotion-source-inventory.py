"""Read-only deployment/source mapping. Never output source, private identifiers or credentials."""
import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

DEV_REF = "e029e326cabf073aef7b922f4e4760fc2197a744"
PROD_REF = "b20f5ee447fc21236138cba4ac36cb1fd31f874b"
SPECS = {
    "TEST": {
        "admin": ("marianna - approvazioni test",81,"dc999d434ed622523171af8b787d8eec3f45179d1fbaf5bb1cf08c7caf8faf19"),
        "personal": ("marianna - portale autenticato test",74,"3579d4702be89056975c4aae532e92f8c5f4791477ad4f6285ea964acf51a04e"),
        "central": ("marianna - ponte archivio test",55,"76605ad0ba895b5738bf6fcb0c06c8400015d3ffc2060e94310e4899ed538d93"),
        "staff": ("marianna - gestione prestazioni test",35,"e34d754cd34c471e53dc2afcac3fcddf706466bd3cac8489334bbae5d6123620"),
    },
    "PROD": {
        "admin": ("marianna - approvazioni prod",3,"27900a8111a260b0e5b50ca04cc573656245fc81c74a1950f6aecb086fb1adfd"),
        "personal": ("marianna - portale autenticato prod",1,"aca8ab7e6a382bd7e23acb8b206f20cc9d4a2f5d061b02861beea2762dd03e5b"),
        "central": ("marianna - ponte archivio prod",5,"66a82a8f507b3d7fcd480cb21097cff415e23c196a6c29496fb4e45875e7596a"),
        "staff": ("marianna - archivio operativo prod",3,"be3a17ffe29557fbcbc73da63f26e09f54d28fae6cd8c149bf8863eb696d317d"),
    }
}
STAFF_PROD_PARENT = "1dc69570be831e6ee1109801cde6f615a076896f2b641e5ad63c25d22dae77c4"
PRIMARY = {"admin":"AdminTest.gs","personal":"PonteIdentitaMariannaTest.gs",
           "central":"PonteArchivioPrivatoTest.gs","staff":"Prestazioni.gs"}
SCOPES = {"TEST":"https://www.googleapis.com/auth/script.projects",
          "PROD":"https://www.googleapis.com/auth/script.projects.readonly"}
DEPLOY_SCOPE = "https://www.googleapis.com/auth/script.deployments"

def hashtext(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()

def norm(s):
    return s.replace("\r\n","\n").rstrip("\n")

def digest(files):
    return hashtext(json.dumps(sorted((n,t,s) for (n,t),s in files.items()),
                               ensure_ascii=False,separators=(",",":")))

def api_get(url,token):
    # Fixed Google Apps Script API origin, exclusively GET.
    if not url.startswith("https://script.googleapis.com/v1/projects/"):
        raise ValueError("unexpected_api_origin")
    for n,delay in enumerate((0,3,7)):
        if delay: time.sleep(delay)
        try:
            req=urllib.request.Request(url,method="GET",headers={"Authorization":"Bearer "+token})
            with urllib.request.urlopen(req,timeout=25) as res:
                return json.load(res)
        except (urllib.error.URLError,TimeoutError) as e:
            if n==2 or isinstance(e,urllib.error.HTTPError) and e.code not in (429,500,502,503,504):
                raise

def oauth(key,scope):
    data=urllib.parse.urlencode({"client_id":os.environ["CLIENT_ID"],
        "client_secret":os.environ["CLIENT_SECRET"],
        "refresh_token":os.environ[key],"grant_type":"refresh_token"}).encode()
    req=urllib.request.Request("https://oauth2.googleapis.com/token",method="POST",data=data)
    with urllib.request.urlopen(req,timeout=25) as res:
        obj=json.load(res)
    granted=set(obj.get("scope","").split())
    allowed={scope}
    if not scope.endswith(".readonly"): allowed.add(scope+".readonly")
    if scope not in granted or not granted.issubset(allowed):
        raise ValueError("scope_mismatch")
    return obj["access_token"]

def source_map(doc,expected_id):
    if doc.get("scriptId")!=expected_id:
        raise ValueError("source_identity_mismatch")
    files={}
    for f in doc.get("files",[]):
        k=(f["name"],f["type"])
        if k in files or k[1] not in ("SERVER_JS","HTML","JSON") or not isinstance(f.get("source"),str):
            raise ValueError("invalid_file_set")
        files[k]=f["source"]
    if ("appsscript","JSON") not in files: raise ValueError("manifest_missing")
    json.loads(files[("appsscript","JSON")])
    return files

def git_sources(ref):
    paths=subprocess.check_output(["git","ls-tree","-r","--name-only",ref,"--","backend"],
                                 text=True).splitlines()
    out={}
    for p in paths:
        if not re.fullmatch(r"backend/[A-Za-z0-9_.-]+\.(gs|html|json)",p): continue
        out[p.removeprefix("backend/")]=subprocess.check_output(
            ["git","show",ref+":"+p]).decode("utf-8")
    if not out: raise ValueError("git_reference_missing")
    return out

def expected_paths(role,key):
    name,kind=key
    if key==("Codice","SERVER_JS"): return [PRIMARY[role]]
    if role=="staff" and key==("NotificheComuniTest","SERVER_JS"):
        return ["NotificheAssistentiTest.gs","NotificheComuniTest.gs"]
    ext={"SERVER_JS":".gs","HTML":".html","JSON":".json"}[kind]
    return [name+ext]

def matches(source,repo_files):
    return sorted(p for p,s in repo_files.items() if norm(s)==norm(source))

def self_test():
    assert matches("abc\n",{"X.gs":"abc","Y.gs":"def"})==["X.gs"]
    assert expected_paths("staff",("Codice","SERVER_JS"))==["Prestazioni.gs"]
    assert expected_paths("staff",("NotificheComuniTest","SERVER_JS"))[0]=="NotificheAssistentiTest.gs"
    assert digest({("A","HTML"):"x",("B","SERVER_JS"):"y"})==digest({("B","SERVER_JS"):"y",("A","HTML"):"x"})
    try:
        source_map({"scriptId":"other","files":[]},"expected")
    except ValueError: pass
    else: raise AssertionError("wrong identity accepted")
    print("Source inventory synthetic checks PASS",flush=True)

def main(env):
    self_test()
    dev=git_sources(DEV_REF)
    prod=git_sources(PROD_REF)
    names=set(pathlib.Path(p).stem for p in dev.keys()|prod.keys())|{"Codice","appsscript"}
    project_token=oauth("PROJECT_TOKEN",SCOPES[env])
    deploy_token=oauth("DEPLOY_TOKEN",DEPLOY_SCOPE)
    ids=[os.environ["ID_"+role.upper()].strip() for role in SPECS[env]]
    if not all(ids) or len(set(ids))!=4: raise ValueError("project_ids_invalid")
    for role,sid in zip(SPECS[env],ids):
        title,version,pin=SPECS[env][role]
        base="https://script.googleapis.com/v1/projects/"+urllib.parse.quote(sid,safe="")
        meta=api_get(base,project_token)
        if meta.get("scriptId")!=sid or meta.get("title","").strip().casefold().replace("–","-").replace("—","-")!=title:
            raise ValueError("project_identity_mismatch")
        if role=="staff" and env=="PROD" and hashtext(meta.get("parentId",""))!=STAFF_PROD_PARENT:
            raise ValueError("archive_parent_mismatch")
        page=None
        candidates=[]
        for _ in range(100):
            doc=api_get(base+"/deployments"+("?" + urllib.parse.urlencode({"pageToken":page}) if page else ""),deploy_token)
            for item in doc.get("deployments",[]):
                cfg=item.get("deploymentConfig",{})
                if cfg.get("scriptId")!=sid: raise ValueError("deployment_identity_mismatch")
                if type(cfg.get("versionNumber")) is int and cfg["versionNumber"]>0 and any(e.get("entryPointType")=="WEB_APP" for e in item.get("entryPoints",[])):
                    candidates.append(item)
            page=doc.get("nextPageToken")
            if not page: break
        else: raise ValueError("pagination_limit")
        if len(candidates)!=1: raise ValueError("deployment_ambiguity")
        target=candidates[0]
        if hashtext(target["deploymentId"])!=pin or target["deploymentConfig"]["versionNumber"]!=version:
            raise ValueError("version_or_target_mismatch")
        dep_url=base+"/deployments/"+urllib.parse.quote(target["deploymentId"],safe="")
        if api_get(dep_url,deploy_token)!=target: raise ValueError("deployment_read_disagreement")
        active=source_map(api_get(base+"/content?versionNumber="+str(version),project_token),sid)
        head=source_map(api_get(base+"/content",project_token),sid)
        if role=="staff" and env=="TEST":
            guard=re.findall(r"testSpreadsheetId\s*:\s*['\"]([^'\"]+)['\"]",active.get(("Codice","SERVER_JS"),""))
            if len(guard)!=1 or guard[0]!=meta.get("parentId"):raise ValueError("test_archive_parent_mismatch")
        print("PROJECT",env,role,"version",version,"files",len(active),"digest",digest(active),
              "editor_delta",sum(active.get(k)!=head.get(k) for k in active.keys()|head.keys()),flush=True)
        for i,(k,source) in enumerate(sorted(active.items())):
            n,t=k
            # Unknown labels are not logged, and source bodies are never exported.
            safe=n if n in names else "unmapped_"+str(i)
            d,p=matches(source,dev),matches(source,prod)
            expected=expected_paths(role,k)
            print("FILE",env,role,safe,t,"sha256",hashtext(norm(source)),
                  "dev_match",",".join(d) or "-", "prod_match",",".join(p) or "-",
                  "expected_present",",".join(x for x in expected if x in (dev if env=="TEST" else prod)) if n in names else "-",
                  flush=True)
        m=json.loads(active[("appsscript","JSON")])
        web=m.get("webapp",{})
        access=web.get("access")
        execute=web.get("executeAs")
        print("MANIFEST",env,role,"access",access if access in ("MYSELF","DOMAIN","ANYONE","ANYONE_ANONYMOUS") else "UNCLASSIFIED",
              "execute",execute if execute in ("USER_ACCESSING","USER_DEPLOYING") else "UNCLASSIFIED",
              "advanced_sheets",any(x.get("serviceId")=="sheets" for x in m.get("dependencies",{}).get("enabledAdvancedServices",[])),
              "explicit_scope_count",len(m.get("oauthScopes",[])),flush=True)
        if api_get(dep_url,deploy_token)!=target or source_map(api_get(base+"/content?versionNumber="+str(version),project_token),sid)!=active:
            raise ValueError("baseline_changed")
    print("Inventory complete",env,"four projects, no Google mutations or source exports.",flush=True)

if __name__=="__main__":
    try:
        if sys.argv[1:] == ["--self-test"]: self_test()
        elif len(sys.argv)==2 and sys.argv[1] in SPECS: main(sys.argv[1])
        else: sys.exit(2)
    except Exception as e:
        print("Inventory blocked:",type(e).__name__,getattr(e,"code",""),str(e) if isinstance(e,ValueError) and re.fullmatch(r"[a-z_]+",str(e)) else "",flush=True)
        sys.exit(1)
