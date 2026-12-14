"""Read-only DEV parity inventory, not a promotion or live parity certificate.

Compare committed Git blobs, never publish or print source content. The
historical promotion-candidate tree is NOT the actual PROD deployment.
Every difference, including unmapped units, is open until reviewed.
"""
from pathlib import PurePosixPath, Path
import json
import subprocess
import unittest

ROOT=Path(__file__).resolve().parents[1]
ROLES=("admin","personal","staff","central")
EXTENSIONS=(".gs",".html",".json")

def inventory(tree):
    dev={}
    candidate={r:{} for r in ROLES}
    for path,sha in tree.items():
        p=PurePosixPath(path)
        if p.suffix.lower() not in EXTENSIONS:continue
        if len(p.parts)==2 and p.parts[0]=="backend":
            dev[p.name]=sha
        elif len(p.parts)==3 and p.parts[0]=="promotion-candidate":
            role=p.parts[1]
            if role not in candidate:raise ValueError("unmapped_candidate_role")
            candidate[role][p.name]=sha
        elif p.parts[0] in ("backend","promotion-candidate"):
            raise ValueError("unmapped_nested_source")
    if not dev or any(not units for units in candidate.values()):
        raise ValueError("missing_source_inventory")
    return dev,candidate

def compare(dev,candidate):
    mapped=set()
    report={}
    for role in ROLES:
        rows=[]
        for name,sha in sorted(candidate[role].items()):
            mapped.add(name)
            old=dev.get(name)
            state="IDENTICAL" if old==sha else ("REVIEW_DIFFERENCE" if old else "REVIEW_CANDIDATE_ONLY")
            rows.append({"unit":name,"dev_blob":old,"candidate_blob":sha,"state":state})
        report[role]=rows
    extra=sorted(set(dev)-mapped)
    return report,extra

def git(*args):
    return subprocess.check_output(["git",*args],cwd=ROOT)

def git_tree(commit):
    entries={}
    for record in git("ls-tree","-r","-z",commit).split(b"\0"):
        if not record:continue
        metadata,path=record.split(b"\t",1)
        mode,kind,sha=metadata.decode().split()
        if kind=="blob":entries[path.decode()]=sha
    return entries

def report():
    commit=git("rev-parse","HEAD").decode().strip()
    tree=git_tree(commit)
    dev,candidate=inventory(tree)
    rows,extra=compare(dev,candidate)
    print("PARITY_INVENTORY_COMMIT",commit)
    for role,units in rows.items():
        counts={s:sum(u["state"]==s for u in units) for s in ("IDENTICAL","REVIEW_DIFFERENCE","REVIEW_CANDIDATE_ONLY")}
        print("PARITY_ROLE",role,json.dumps(counts,sort_keys=True))
        for u in units:
            if u["state"]!="IDENTICAL":print("PARITY_OPEN",role,u["unit"],u["state"])
    for name in extra:print("PARITY_OPEN DEV_ONLY",name)
    open_count=sum(u["state"]!="IDENTICAL" for units in rows.values() for u in units)+len(extra)
    print("PARITY_COUNTS identical",sum(u["state"]=="IDENTICAL" for units in rows.values() for u in units),"open",open_count)
    print("PARITY_SOURCE_STATUS","BLOCKED_OPEN_DIFFERENCES" if open_count else "SOURCE_MATCH_ONLY")
    # Matching source is not equivalent to matching live behavior.
    print("PARITY_RELEASE_STATUS NOT_CERTIFIED: live TEST/PROD versions, approved environmental differences, behavior and automations require evidence")
    return rows,extra

class Tests(unittest.TestCase):
    def fixture(self):
        tree={"backend/A.gs":"a","backend/B.html":"b","backend/C.gs":"c",
              "promotion-candidate/admin/A.gs":"a",
              "promotion-candidate/personal/B.html":"b",
              "promotion-candidate/staff/A.gs":"a",
              "promotion-candidate/central/C.gs":"c"}
        return tree
    def test_exact_and_shared_units(self):
        rows,extra=compare(*inventory(self.fixture()))
        self.assertEqual(extra,[])
        self.assertEqual(sum(r["state"]=="IDENTICAL" for units in rows.values() for r in units),4)
    def test_difference_not_automatically_approved(self):
        tree=self.fixture();tree["promotion-candidate/admin/A.gs"]="changed"
        rows,_=compare(*inventory(tree))
        self.assertEqual(rows["admin"][0]["state"],"REVIEW_DIFFERENCE")
        self.assertEqual(rows["staff"][0]["state"],"IDENTICAL")
    def test_both_directions_of_missing_source(self):
        tree=self.fixture();tree["backend/New.gs"]="new";tree["promotion-candidate/central/Only.gs"]="other"
        rows,extra=compare(*inventory(tree))
        self.assertEqual(extra,["New.gs"])
        self.assertEqual(rows["central"][1]["state"],"REVIEW_CANDIDATE_ONLY")
    def test_missing_role_and_nested_source_fail_closed(self):
        tree=self.fixture();del tree["promotion-candidate/staff/A.gs"]
        with self.assertRaisesRegex(ValueError,"missing_source"):inventory(tree)
        tree=self.fixture();tree["promotion-candidate/unknown/A.gs"]="a"
        with self.assertRaisesRegex(ValueError,"unmapped_candidate_role"):inventory(tree)
        tree=self.fixture();tree["backend/sub/A.gs"]="a"
        with self.assertRaisesRegex(ValueError,"unmapped_nested_source"):inventory(tree)
    def test_current_committed_inventory(self):
        rows,extra=compare(*inventory(git_tree(git("rev-parse","HEAD").decode().strip())))
        self.assertEqual(set(rows),set(ROLES))
        self.assertTrue(all(rows.values()))

if __name__=="__main__":
    import sys
    if sys.argv[1:]==["--report"]:report()
    elif sys.argv[1:]==["--test"]:unittest.main(argv=[sys.argv[0]],verbosity=2)
    else:raise SystemExit("use --test or --report")
