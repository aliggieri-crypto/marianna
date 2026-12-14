"""Deterministic TEST candidate and read-only HEAD reconciliation.

No network, credential, workflow dispatch or mutation. Native sources remain
in memory. A reviewed private plan binds every project and Git blob.
"""
import copy
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import sys

def load(name,file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m

q=load("materializer_clearance","test-release-clearance.py")
boot=load("materializer_bootstrap","notification-maintenance-bootstrap.py")
inv=q.b.a.inventory
require=q.require
ROOT=Path(__file__).resolve().parents[1]
MANIFEST=("appsscript","JSON")
ROLES=q.ROLES

def git(*args):
    return subprocess.check_output(["git",*args],cwd=ROOT)

def exact_commit(commit):
    require(q.hexstr(commit,40),"invalid_candidate_commit")
    require(git("rev-parse","--verify",commit+"^{commit}").decode().strip()==commit,"candidate_commit_mismatch")
    # Only an ancestor of the checked-out DEV commit is accepted.
    require(git("merge-base","--is-ancestor",commit,"HEAD")==b"","unrelated_candidate_commit")

def read_unit(commit,path,blob):
    require(q.hexstr(blob,40),"invalid_git_blob")
    require(git("rev-parse",commit+":"+path).decode().strip()==blob,"candidate_blob_mismatch")
    return git("show",commit+":"+path).decode("utf-8")

def materialize(commit,initial,plan):
    """Plan is private, reviewed independently; never infer approval from Git.
    Exact full baseline and resulting digest cover all preserved native units.
    """
    exact_commit(commit)
    require(type(plan) is dict and set(plan)=={"environment","candidate","projects"} and
            plan["environment"]=="TEST" and plan["candidate"]==commit,"plan_binding_mismatch")
    require(set(initial)==set(plan["projects"])==ROLES,"invalid_roles")
    updated={};approved={}
    for role in q.ORDER:
        s=initial[role];p=plan["projects"][role]
        require(type(p) is dict and set(p)=={"version","project","deployment","metadata","baseline","result","patch"},"invalid_plan_role")
        require(s.editor==s.published,"unreconciled_editor")
        require(p["version"]==s.version and p["project"]==s.project_fingerprint and
                p["deployment"]==s.deployment_fingerprint==inv.SPECS["TEST"][role][2] and
                p["metadata"]==q.b.j.digest(s.deployment_metadata) and
                p["baseline"]==inv.digest(s.published),"baseline_binding_mismatch")
        require(type(p["patch"]) is list,"invalid_patch")
        wanted=copy.deepcopy(s.published);scope=set()
        for op in p["patch"]:
            require(type(op) is dict and set(op)=={"name","type","before","path","blob"},"invalid_operation")
            name,kind=op["name"],op["type"]
            require(type(name) is str and re.fullmatch(r"[A-Za-z0-9_.-]+",name) and kind in ("SERVER_JS","HTML"),"invalid_unit")
            key=(name,kind)
            require(key not in scope and (role!="central" or key not in q.GUARD_UNITS),"forbidden_or_duplicate_unit")
            old=s.published.get(key)
            require(op["before"]==(None if old is None else inv.hashtext(old)),"unit_baseline_mismatch")
            path=op["path"]
            require(type(path) is str and path in ["backend/"+x for x in inv.expected_paths(role,key)],"unexpected_unit_mapping")
            source=read_unit(commit,path,op["blob"])
            require(source!=old,"no_op_patch")
            wanted[key]=source;scope.add(key)
        require(MANIFEST in s.published and wanted[MANIFEST]==s.published[MANIFEST],"manifest_change_forbidden")
        require(inv.digest(wanted)==p["result"],"candidate_digest_mismatch")
        updated[role]=wanted
        if scope:approved[role]=scope
    q.describe(initial,updated,approved)
    rows={r:{"backup":None,"release":s.version,"phase":"published_verified","project":s.project_fingerprint,
             "deployment":s.deployment_fingerprint,"metadata":q.b.j.digest(s.deployment_metadata)} for r,s in initial.items()}
    q.b.c.validate_scope(initial,updated,approved,q.ORDER,rows,metadata_digest=q.b.j.digest)
    return updated,approved

def reconciliation(native55,native58,web,head):
    """Validate preservation against the already reviewed bootstrap pins.
    Report hashes and categories only, not source contents or private IDs.
    Does NOT approve either delta or write a new HEAD.
    """
    p=boot.p
    require(p.digest(native55)==p.BASE_DIGEST and p.digest(native58)==boot.HEAD_DIGEST,"native_backup_drift")
    expected_web,expected_head=p.assemble(native55,native58)
    require(web==expected_web and head==expected_head and p.digest(web)==boot.WEB_DIGEST and
            p.digest(head)==boot.NEXT_HEAD_DIGEST,"bootstrap_candidate_drift")
    delta=p.changes(web,head)
    require(delta==p.changes(native55,native58) and len(delta)==3,"editor_delta_changed")
    units=[]
    for key in sorted(delta):
        a,b=web.get(key),head.get(key)
        units.append({"kind":key[1],"operation":"add" if a is None else "remove" if b is None else "replace",
            "web":None if a is None else inv.hashtext(a),"head":None if b is None else inv.hashtext(b),
            "status":"REVIEW_REQUIRED"})
    return {"status":"BLOCKED_UNREVIEWED_HEAD","native_backup":boot.BACKUP,"native_web_baseline":boot.BASE,
        "web_digest":p.digest(web),"head_digest":p.digest(head),"units":units,
        "ordinary_release_allowed":False,"automatic_head_write_allowed":False}
