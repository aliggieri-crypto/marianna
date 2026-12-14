"""Check the review inventory and run identical session tests on two Git trees.
Read-only; historical release reference is not live PROD. No credentials.
"""
from pathlib import Path
import importlib.util
import json
import re
import shutil
import subprocess
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("inventory",ROOT/"tools/parity-source-inventory.py")
inv=importlib.util.module_from_spec(spec);spec.loader.exec_module(inv)
HOT="9589f37b6990cd649cdd20a173b5f44bf6875485"
SUITES=("admin-session-navigation.test.cjs","marianna-section-reuse.test.cjs",
        "assistant-section-reuse.test.cjs","pressure-session-reuse.test.cjs")
UI={"admin":"Admin.html","personal":"PonteMarianna.html","staff":"AreaPersonale.html"}
CATEGORIES={"presentation_and_export","presentation_and_hotfix","environment_guard","preserve_candidate_unit",
            "functional_reconciliation","module_layout","diagnostic_boundary","new_test_only","separate_project","legacy_review"}

def require(ok,code):
    if not ok:raise ValueError(code)

def expected(devtree,candtree):
    dev,_=inv.inventory(devtree);_,cand=inv.inventory(candtree)
    result={}
    mapped=set()
    for role,units in cand.items():
        for unit,blob in units.items():
            mapped.add(unit)
            old=dev.get(unit)
            if old!=blob:
                result[role+"/"+unit]={"devPath":"backend/"+unit if old else None,"devBlob":old,
                    "candidatePath":"promotion-candidate/"+role+"/"+unit,"candidateBlob":blob}
    for unit in set(dev)-mapped:
        result["DEV_ONLY/"+unit]={"devPath":"backend/"+unit,"devBlob":dev[unit],
                                  "candidatePath":None,"candidateBlob":None}
    return result

def validate(data,devtree,candtree):
    require(data["schemaVersion"]==1 and data["status"]=="NOT_CERTIFIED","invalid_review_status")
    require(data["referenceCandidateCommit"]==HOT,"unexpected_reference")
    wanted=expected(devtree,candtree)
    seen=set()
    for row in data["rows"]:
        key=row["key"]
        require(key in wanted and key not in seen,"unexpected_or_duplicate_review")
        seen.add(key)
        require(all(row[k]==v for k,v in wanted[key].items()),"review_blob_drift")
        require(row["category"] in CATEGORIES and type(row["review"]) is str and bool(row["review"].strip()),"missing_review")
        require(row["status"]=="OPEN","unverified_review_approval")
    require(seen==set(wanted),"unreviewed_difference")
    return len(seen)

def run_suite(ref,source_kind):
    with tempfile.TemporaryDirectory(prefix="marianna-parity-") as tmp:
        base=Path(tmp);(base/"backend").mkdir();(base/"tests").mkdir()
        for role,name in UI.items():
            path="backend/"+name if source_kind=="DEV" else "promotion-candidate/"+role+"/"+name
            (base/"backend"/name).write_bytes(inv.git("show",ref+":"+path))
        for name in SUITES:
            shutil.copyfile(ROOT/"tests"/name,base/"tests"/name)
        p=subprocess.run(["node","--test",*["tests/"+n for n in SUITES]],cwd=base,
            stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=90)
        # Report counts and failed test titles, not source or fixture bodies.
        for line in p.stdout.splitlines():
            if re.fullmatch(r"# (tests|pass|fail|skipped|cancelled|todo) [0-9]+",line) or re.match(r"^not ok [0-9]+ - ",line):
                print(source_kind,line,flush=True)
        return p.returncode

def main():
    data=json.loads((ROOT/"parity-source-review.json").read_text())
    head=inv.git("rev-parse","HEAD").decode().strip()
    require(re.fullmatch(r"[a-f0-9]{40}",data["baselineDevCommit"]),"invalid_dev_reference")
    require(inv.git("merge-base","--is-ancestor",data["baselineDevCommit"],head)==b"","unrelated_dev_reference")
    count=validate(data,inv.git_tree(head),inv.git_tree(HOT))
    # Also validate the exact documented DEV baseline.
    require(validate(data,inv.git_tree(data["baselineDevCommit"]),inv.git_tree(HOT))==count,"baseline_review_mismatch")
    print("PARITY_REVIEW",count,"classified; all OPEN; no approval")
    print("PARITY_REFERENCE",HOT,"DEV",head)
    a=run_suite(head,"DEV");b=run_suite(HOT,"HOTFIX_REFERENCE")
    print("PARITY_SHARED_TEST_STATUS","PASS" if a==b==0 else "DIFFERENCE_OR_FAILURE")
    print("PARITY_RELEASE_STATUS NOT_CERTIFIED")
    return int(bool(a or b))

class Tests(unittest.TestCase):
    def setUp(self):
        self.data=json.loads((ROOT/"parity-source-review.json").read_text())
        self.dev=inv.git_tree(self.data["baselineDevCommit"])
        self.cand=inv.git_tree(HOT)
    def test_exact_inventory(self):
        self.assertEqual(validate(self.data,self.dev,self.cand),29)
    def test_missing_review(self):
        self.data["rows"].pop()
        with self.assertRaisesRegex(ValueError,"unreviewed"):validate(self.data,self.dev,self.cand)
    def test_drift(self):
        r=next(r for r in self.data["rows"] if r["devPath"] and r["candidatePath"])
        self.dev[r["devPath"]]="a"*40
        with self.assertRaisesRegex(ValueError,"drift"):validate(self.data,self.dev,self.cand)
    def test_unverified_approval(self):
        self.data["rows"][0]["status"]="APPROVED"
        with self.assertRaisesRegex(ValueError,"approval"):validate(self.data,self.dev,self.cand)

if __name__=="__main__":
    import sys
    if sys.argv[1:]==["--test"]:unittest.main(argv=[sys.argv[0]],verbosity=2)
    elif sys.argv[1:]==["--compare"]:sys.exit(main())
    else:raise SystemExit("use --test or --compare")
