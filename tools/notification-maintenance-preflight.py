"""Read-only TEST bridge readiness check. Never exports live sources or URLs."""
import importlib.util
import json
import os
import pathlib
import re
import sys
import urllib.parse
import hashlib
import subprocess

def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,pathlib.Path(__file__).with_name(filename))
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
i=load("inventory","promotion-source-inventory.py")
t=load("maintenance_transport","notification-maintenance-transport.py")
p=load("bootstrap_plan","notification-maintenance-bootstrap-plan.py")
def require(ok,code):
    if not ok:raise ValueError(code)
def main():
    require(os.environ.get("GITHUB_REF")=="refs/heads/dev-ottimizzazione","wrong_branch")
    sid=os.environ["ID_CENTRAL"].strip()
    require(bool(re.fullmatch(r"[A-Za-z0-9_-]+",sid)),"invalid_test_id")
    project=i.oauth("PROJECT_TOKEN",i.SCOPES["TEST"])
    deploy=i.oauth("DEPLOY_TOKEN",i.DEPLOY_SCOPE)
    base="https://script.googleapis.com/v1/projects/"+sid
    title,version,pin=i.SPECS["TEST"]["central"]
    meta=i.api_get(base,project)
    require(meta.get("scriptId")==sid and meta.get("title","").strip().casefold().replace("–","-").replace("—","-")==title,"wrong_test_project")
    def target():
        result=[];seen=set();page=""
        for _ in range(100):
            doc=i.api_get(base+"/deployments"+("?" + urllib.parse.urlencode({"pageToken":page}) if page else ""),deploy)
            for d in doc.get("deployments",[]):
                require(d.get("deploymentConfig",{}).get("scriptId")==sid,"deployment_identity_mismatch")
                if type(d["deploymentConfig"].get("versionNumber")) is int and d["deploymentConfig"]["versionNumber"]>0 and any(e.get("entryPointType")=="WEB_APP" for e in d.get("entryPoints",[])):result.append(d)
            page=doc.get("nextPageToken","")
            if not page:break
            require(page not in seen,"pagination_cycle");seen.add(page)
        else:raise ValueError("pagination_limit")
        require(len(result)==1,"deployment_ambiguity")
        d=result[0]
        require(i.hashtext(d.get("deploymentId",""))==pin,"wrong_test_deployment")
        require(i.api_get(base+"/deployments/"+urllib.parse.quote(d["deploymentId"],safe=""),deploy)==d,"deployment_read_disagreement")
        return d
    before=target()
    actual=before["deploymentConfig"]["versionNumber"]
    require(actual==version,"test_version_changed")
    t.verified_url(before,sid,version)
    active=i.source_map(i.api_get(base+"/content?versionNumber="+str(version),project),sid)
    editor=i.source_map(i.api_get(base+"/content",project),sid)
    require(i.digest(active)=="5f01c93663520bcbd61eca145f934a4d21c2c4a205a97f3a478dce224e85c7ae","test_source_changed")
    require(target()==before,"deployment_changed_during_read")
    require(i.source_map(i.api_get(base+"/content",project),sid)==editor,"editor_changed_during_read")
    delta={k for k in active.keys()|editor.keys() if active.get(k)!=editor.get(k)}
    print("TEST identity, pinned URL and version",actual,"verified; no web command sent.",flush=True)
    print("HEAD differences from published:",len(delta),flush=True)
    for k in (("Codice","SERVER_JS"),("NotifichePonteTest","SERVER_JS")):
        print("Maintenance touched unit",k[0],"present",k in active and k in editor,"HEAD differs",k in delta,flush=True)
    # Reconcile only the known TEST source units against Git, in memory.
    dev=i.git_sources("e029e326cabf073aef7b922f4e4760fc2197a744")
    current=i.git_sources("f1da2a0db1e3fbb886fab6edbbc8e1fafb60de11")
    known={pathlib.Path(p).stem for p in dev}|{"Codice","appsscript"}
    for index,k in enumerate(sorted(delta)):
        safe=k[0] if k[0] in known else "unmapped_"+str(index)
        old_match=i.matches(active.get(k,""),dev) if k in active else []
        new_match=i.matches(editor.get(k,""),current) if k in editor else []
        print("DELTA",safe,k[1],"published_git",",".join(old_match) or "-","head_git",",".join(new_match) or "-",
              "head_matches_old_git",bool(k in editor and i.matches(editor[k],dev)),flush=True)
    candidate,head_candidate=p.assemble(active,editor)
    # Parse complete combined server sources locally, without executing or exporting them.
    for label,files in (("web",candidate),("editor",head_candidate)):
        source="\n;\n".join(s for (n,k),s in sorted(files.items()) if k=="SERVER_JS")
        check=subprocess.run(["node","--check"],input=source.encode(),stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=20)
        require(check.returncode==0,"assembled_source_syntax_error")
        print("Assembled",label,"syntax verified; source digest",i.digest(files),flush=True)
    backup=i.source_map(i.api_get(base+"/content?versionNumber=58",project),sid)
    print("Native snapshot 58 matches current editor:",backup==editor,flush=True)
    print("Editor source digest",i.digest(editor),flush=True)
    print("Exact four-unit patch; three editor differences preserved and excluded from web candidate.",flush=True)
    print("BOOTSTRAP_PLAN_VERIFIED_READ_ONLY",flush=True)
    print("Read-only preflight completed; no properties, triggers, versions or deployments changed.",flush=True)
if __name__=="__main__":
    try:main()
    except Exception as exc:
        print("TEST preflight blocked:",type(exc).__name__,str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]+",str(exc)) else "",flush=True)
        sys.exit(1)
