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

def describe_additions(published,editor):
    """Conservative static indicators, not an execution or proof of reachability."""
    old="\n".join(v for k,v in published.items() if k[1] in ("HTML","SERVER_JS"))
    declared=lambda s:set(re.findall(r"\bfunction\s+([A-Za-z_$][\w$]*)\s*\(",s))
    baseline_names=declared(old)
    added=[(k,v) for k,v in sorted(editor.items()) if k not in published and k[1]=="SERVER_JS"]
    categories={
        "diagnostics":r"\b(?:diagnos\w*|debug\w*|smoke\w*|console|Logger)\b",
        "identity_or_configuration":r"\b(?:Session|PropertiesService|ScriptApp|getOAuthToken)\b",
        "spreadsheet":r"\b(?:SpreadsheetApp|Sheets)\b",
        "mail":r"\b(?:MailApp|GmailApp)\b",
        "external_network":r"\bUrlFetchApp\b",
        "drive_or_docs":r"\b(?:DriveApp|Drive|DocumentApp)\b",
        "calendar":r"\bCalendarApp\b",
        "possible_write":r"\b(?:setValue|setValues|appendRow|deleteRow|setProperty|deleteProperty|sendEmail|newTrigger|deleteTrigger|createFile|setSharing|setTrashed)\s*\(",
        "dynamic_execution":r"\b(?:eval|Function)\s*\(",
    }
    out=[]
    for index,(key,source) in enumerate(added,1):
        names=declared(source)
        other="\n".join(v for k,v in added if k!=key)
        out.append({"index":index,"lines":len(source.splitlines()),"named_functions":len(names),
            "baseline_name_collisions":len(names&baseline_names),
            "other_added_name_collisions":len(names&declared(other)),
            "literal_references_from_baseline":sum(bool(re.search(r"(?<![\w$])"+re.escape(n)+r"(?![\w$])",old)) for n in names),
            "literal_references_from_other_additions":sum(bool(re.search(r"(?<![\w$])"+re.escape(n)+r"(?![\w$])",other)) for n in names),
            "entrypoint_names_present":sorted(names&{"doGet","doPost","onOpen","onEdit","onInstall","inviaNotificheProgrammateTest"}),
            "indicators":sorted(k for k,pattern in categories.items() if re.search(pattern,source,re.I))})
    return out

def describe_manifest(published,editor):
    a1,b1=(json.loads(v[MANIFEST]) for v in (published,editor))
    def enum(v,allowed):return v if isinstance(v,str) and v in allowed else ("ABSENT" if v is None else "OTHER")
    def fields(m):
        web=m.get("webapp",{});execution=m.get("executionApi",{})
        return {"web_access":enum(web.get("access"),{"MYSELF","DOMAIN","ANYONE","ANYONE_ANONYMOUS"}),
            "web_execute_as":enum(web.get("executeAs"),{"USER_ACCESSING","USER_DEPLOYING"}),
            "execution_api_access":enum(execution.get("access"),{"MYSELF","DOMAIN","ANYONE","ANYONE_ANONYMOUS"}),
            "execution_api_present":"executionApi" in m}
    return {"published":fields(a1),"editor":fields(b1),"semantic_equal":a1==b1}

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
        # No repeated native-version search: prior backup evidence retained.
        if role=="central":
            require(adapter.read_version(role,58)==s.editor,"known_backup_drift")
        findings=describe_additions(s.published,s.editor)
        require(len(findings)==(2 if role=="central" else 1),"unexpected_addition_count")
        manifest=describe_manifest(s.published,s.editor)
        require(adapter.observe(role)==s,"editor_changed_during_review")
        for row in findings:print("ADDED_MODULE",role,json.dumps(row,sort_keys=True),flush=True)
        print("MANIFEST_CONTRACT",role,json.dumps(manifest,sort_keys=True),flush=True)
        print("STATIC_ONLY",role,"no functions executed; no reachability or safety proof",flush=True)
    print("READ_ONLY_REVIEW_COMPLETE; no writes; no approval inferred",flush=True)

if __name__=="__main__":
    try:main()
    except Exception as exc:
        print("Review blocked:",type(exc).__name__,str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]+",str(exc)) else "",flush=True)
        sys.exit(1)
