"""Read-only preflight for maintenance bootstrap. No mutation entrypoint."""
import importlib.util
import os
from pathlib import Path
import re
import sys
import unittest

def load(name, file):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(file))
    m=importlib.util.module_from_spec(spec)
    sys.modules[name]=m
    spec.loader.exec_module(m)
    return m

h=load("maintenance_hotfix_reference","hotfix-incremental-release.py")
o=h.o
i=h.s.inventory
e=h.e
require=e.require
VERSIONS={"central":7,"admin":6,"personal":4,"staff":6}

def check_snapshot(role,snap,expected):
    require(snap.version==VERSIONS[role],"published_version_drift")
    require(snap.deployment_fingerprint==e.TARGETS[role],"deployment_target_drift")
    require(snap.published==expected,"published_source_drift")
    require(snap.editor==expected,"editor_delta_requires_reconciliation")

def compare(adapter,plan,sources,patches,roles=e.ROLES):
    require(tuple(roles) in (e.ROLES,('personal','staff')),'invalid_scope')
    for role in roles:
        snap=adapter.observe(role)
        old=plan["projects"][role]
        native=adapter.read_version(role,old["version"])
        expected=o.prepare_project(role,old,native,native,old["version"],sources)
        expected.update(patches.get(role,{}))
        check_snapshot(role,snap,expected)
        require(adapter.read_version(role,VERSIONS[role])==expected,"native_backup_mismatch")
        require(adapter.observe(role)==snap,"state_changed")
        print("PROD_READ_ONLY_VERIFIED",role,snap.version,"units",len(expected),"digest",i.digest(expected),"HEAD identical",flush=True)
    print("PROD_PREFLIGHT_SCOPE_COMPLETE",",".join(roles),"source and native rollback versions verified; trigger and private configuration not certified",flush=True)

def main():
    require(sys.argv[1:] in (["--observe"],["--observe-remaining"]),"invalid_command")
    require(os.environ.get("GITHUB_REF")=="refs/heads/prod" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","wrong_branch_or_attempt")
    plan,sources,patches=h.inputs()
    ids={role:os.environ["ID_"+role.upper()].strip() for role in e.ROLES}
    read=i.oauth("READ_TOKEN",i.SCOPES["PROD"])
    deploy=i.oauth("DEPLOY_TOKEN",i.DEPLOY_SCOPE)
    def request(kind,method,url,body):
        require(kind in ("project","deployment") and method=="GET" and body is None,"read_only")
        return i.api_get(url,deploy if kind=="deployment" else read)
    compare(h.s.adapter_module.GoogleAdapter("PROD",ids,request),plan,sources,patches,("personal","staff") if sys.argv[1:]==["--observe-remaining"] else e.ROLES)

class Tests(unittest.TestCase):
    def test_exact_git_input(self):
        plan,sources,patches=h.inputs()
        self.assertEqual(set(plan["projects"]),set(VERSIONS))
        self.assertEqual(set(patches),{"admin","personal","staff"})
        self.assertEqual(sum(len(x) for x in patches.values()),4)
        self.assertEqual(h.VERSIONS["central"],VERSIONS["central"])
    def test_checks_fail_closed(self):
        for role,version in VERSIONS.items():
            source={("appsscript","JSON"):"{}"}
            def make(v=version,p=source,ed=source,pin=e.TARGETS[role]):
                return e.Snapshot("fixture",pin,v,p,ed,{})
            check_snapshot(role,make(),source)
            for s in (make(v=version+1),make(p={}),make(ed={}),make(pin="wrong")):
                with self.assertRaises(ValueError):
                    check_snapshot(role,s,source)

if __name__=="__main__":
    if sys.argv[1:]==["--test"]:
        unittest.main(argv=[sys.argv[0]],verbosity=2)
    else:
        try:main()
        except Exception as exc:
            reason=str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]+",str(exc)) else ""
            status=getattr(exc,"code",None)
            print("PROD_PREFLIGHT_STOPPED",type(exc).__name__,reason,status if type(status) is int and 400<=status<=599 else "",flush=True)
            sys.exit(1)
