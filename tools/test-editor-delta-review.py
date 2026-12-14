"""Focused read-only diagnosis of known TEST editor differences.
No source, private identifier, manifest values or credentials are exported.
No native versions are created. No trigger or web command is invoked.
"""
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import urllib.parse

spec=importlib.util.spec_from_file_location("editor_review_adapter",Path(__file__).with_name("promotion-google-adapter.py"))
a=importlib.util.module_from_spec(spec);sys.modules[spec.name]=a;spec.loader.exec_module(a)
i=a.inventory
require=a.require
MANIFEST=("appsscript","JSON")
SAFE_FIELDS={"timeZone","dependencies","exceptionLogging","runtimeVersion","webapp","oauthScopes","executionApi","urlFetchWhitelist","addOns"}
def classify(published,editor):
    result=[]
    for key in sorted(published.keys()|editor.keys()):
        old,new=published.get(key),editor.get(key)
        if old==new:continue
        row={"kind":key[1],"operation":"add" if old is None else "remove" if new is None else "replace"}
        if old is not None and new is not None:
            row["format_only"]=i.norm(old)==i.norm(new)
            if key==MANIFEST:
                a1,b1=json.loads(old),json.loads(new)
                require(type(a1) is dict and type(b1) is dict,"invalid_manifest")
                fields={k for k in a1.keys()|b1.keys() if a1.get(k)!=b1.get(k) or (k in a1)!=(k in b1)}
                row["semantic_equal"]=a1==b1
                row["known_manifest_fields"]=sorted(fields&SAFE_FIELDS)
                row["other_field_count"]=len(fields-SAFE_FIELDS)
            else:
                row["published_lines"]=len(old.splitlines())
                row["editor_lines"]=len(new.splitlines())
        result.append(row)
    return result

def main():
    require(os.environ.get("GITHUB_REF")=="refs/heads/dev-ottimizzazione","wrong_branch")
    project=i.oauth("PROJECT_TOKEN",i.SCOPES["TEST"])
    deployment=i.oauth("DEPLOY_TOKEN",i.DEPLOY_SCOPE)
    def request(kind,method,url,body):
        require(method=="GET" and body is None and kind in ("project","deployment"),"read_only_transport")
        return i.api_get(url,project if kind=="project" else deployment)
    ids={r:os.environ["ID_"+r.upper()].strip() for r in a.ROLES}
    adapter=a.GoogleAdapter("TEST",ids,request)
    for role,expected in (("central",3),("staff",1)):
        s=adapter.observe(role)
        require(s.version==i.SPECS["TEST"][role][1] and i.digest(s.published)==a.TEST_DIGESTS[role],"baseline_drift")
        rows=classify(s.published,s.editor)
        require(len(rows)==expected,"editor_delta_changed")
        # Only the known bridge backup and latest staff versions are examined.
        if role=="central":
            versions=[58]
        else:
            seen=set();page=None;versions=[]
            for _ in range(100):
                suffix="/versions"+("?" + urllib.parse.urlencode({"pageToken":page}) if page else "")
                data=adapter._get(role,"project",suffix)
                for v in data.get("versions",[]):
                    require(v.get("scriptId")==ids[role] and type(v.get("versionNumber")) is int,"version_identity_mismatch")
                    versions.append(v["versionNumber"])
                page=data.get("nextPageToken")
                if not page:break
                require(page not in seen,"pagination_cycle");seen.add(page)
            else:raise ValueError("pagination_limit")
            versions=sorted(set(versions),reverse=True)[:3]
        backup=next((v for v in versions if adapter.read_version(role,v)==s.editor),None)
        require(adapter.observe(role)==s,"editor_changed_during_review")
        print("EDITOR_REVIEW",role,"version",s.version,"delta",len(rows),"matching_native_backup",backup if backup else "not_found_in_checked_versions",flush=True)
        for n,row in enumerate(rows,1):print("EDITOR_DELTA",role,n,json.dumps(row,sort_keys=True),flush=True)
        if role=="central":require(backup==58,"known_backup_drift")
    print("READ_ONLY_REVIEW_COMPLETE; no writes; no approval inferred",flush=True)

if __name__=="__main__":
    try:main()
    except Exception as exc:
        print("Review blocked:",type(exc).__name__,str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]+",str(exc)) else "",flush=True)
        sys.exit(1)
