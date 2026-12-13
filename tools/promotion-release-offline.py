"""Offline release preflight and rollback rehearsal. No network, credentials or live writes."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[1]
ROLES = ("central", "admin", "personal", "staff")
KINDS = {"HTML", "SERVER_JS", "JSON"}
MANIFEST = {
    "admin": ("ANYONE", "USER_ACCESSING", False),
    "personal": ("ANYONE", "USER_ACCESSING", False),
    "central": ("ANYONE_ANONYMOUS", "USER_DEPLOYING", True),
    "staff": ("ANYONE_ANONYMOUS", "USER_DEPLOYING", False),
}

def require(condition, reason):
    if not condition:
        raise ValueError(reason)

def sha(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()

def norm(s):
    return s.replace("\r\n", "\n").rstrip("\n")

def digest(files):
    return sha(json.dumps(sorted((n,t,s) for (n,t),s in files.items()),
                          ensure_ascii=False,separators=(",",":")))

def git(*args):
    return subprocess.check_output(["git",*args],cwd=ROOT)

def inspect_plan(plan):
    require(plan["schemaVersion"] == 1, "unsupported_plan")
    require(plan["status"] == "BLOCKED_NOT_AUTHORIZED", "plan_not_blocked")
    require(set(plan["projects"]) == set(ROLES), "unexpected_projects")
    ref = plan["candidateSourceCommit"]
    require(re.fullmatch(r"[a-f0-9]{40}",ref), "invalid_candidate_ref")
    sources = {}
    counts = {}
    for role in ROLES:
        p = plan["projects"][role]
        existing = set()
        added = set()
        preserved = set()
        require(re.fullmatch(r"[a-f0-9]{64}",p["publishedDigest"]), "invalid_project_digest")
        require(isinstance(p["version"],int) and p["version"] > 0, "invalid_version")
        for op in p["operations"]:
            key = (op["name"],op["type"])
            require(key[1] in KINDS and key not in existing|added, "duplicate_or_invalid_unit")
            action = op["action"]
            if action == "add_if_absent":
                require("baselineSha256" not in op, "addition_has_baseline")
                added.add(key)
            else:
                require(action in {"preserve_exact","compare_and_replace_if_changed"}, "invalid_action")
                require(re.fullmatch(r"[a-f0-9]{64}",op["baselineSha256"]), "invalid_unit_digest")
                existing.add(key)
            if action == "preserve_exact":
                require("candidatePath" not in op, "preserve_has_replacement")
                preserved.add(key)
                if "referencePath" in op:
                    path = op["referencePath"]
                    require(PurePosixPath(path).parent == PurePosixPath("promotion-candidate")/role, "invalid_reference_path")
                    raw = git("show",ref+":"+path)
                    require(sha(norm(raw.decode("utf-8"))) == op["baselineSha256"], "reference_digest_mismatch")
                    require((ROOT/path).read_bytes() == raw, "reference_worktree_drift")
                continue
            path = op["candidatePath"]
            require(PurePosixPath(path).parent == PurePosixPath("promotion-candidate")/role, "invalid_candidate_path")
            require(re.fullmatch(r"[a-f0-9]{40}",op["candidateGitBlob"]), "invalid_git_blob")
            require(git("rev-parse",ref+":"+path).decode().strip() == op["candidateGitBlob"], "pinned_blob_mismatch")
            raw = git("show",ref+":"+path)
            require((ROOT/path).read_bytes() == raw, "candidate_worktree_drift")
            sources[(role,key)] = raw.decode("utf-8")
        require(("appsscript","JSON") in preserved, "manifest_not_preserved")
        require(len(existing) == p["publishedCount"], "baseline_count_mismatch")
        require(len(existing|added) == p["proposedCount"], "candidate_count_mismatch")
        counts[role] = (len(existing),len(added),len(preserved))
    require(("admin",("ValidazioneEconomica","SERVER_JS")) not in sources, "protected_module_replaced")
    return sources, counts

def validate_manifest(role, source):
    m = json.loads(source)
    w = m.get("webapp",{})
    advanced = any(s.get("serviceId") == "sheets"
                   for s in m.get("dependencies",{}).get("enabledAdvancedServices",[]))
    require((w.get("access"),w.get("executeAs"),advanced) == MANIFEST[role],
            "manifest_execution_or_service_changed")
    require(not m.get("oauthScopes"), "manifest_explicit_scopes_require_review")

def prepare_project(role,p,active,editor,version,sources):
    """Pure in-memory preparation; caller must supply authorized snapshot. No I/O."""
    require(version == p["version"], "active_version_drift")
    require(digest(active) == p["publishedDigest"], "published_digest_drift")
    require(editor == active, "editor_drift")
    require(len(active) == p["publishedCount"], "published_count_drift")
    result = dict(active)
    accounted = set()
    for op in p["operations"]:
        key = (op["name"],op["type"])
        action = op["action"]
        if action == "add_if_absent":
            require(key not in active,"addition_already_exists")
        else:
            require(key in active and sha(norm(active[key])) == op["baselineSha256"],"unit_baseline_drift")
            accounted.add(key)
        if action != "preserve_exact":
            result[key] = sources[(role,key)]
    require(accounted == set(active),"unaccounted_live_unit")
    require(len(result) == p["proposedCount"],"proposed_count_drift")
    manifest = ("appsscript","JSON")
    require(result[manifest] == active[manifest],"manifest_replaced")
    validate_manifest(role,active[manifest])
    return result

def rehearse(fail_after=None, uncertain=False, real_writes=False):
    """Synthetic pointer transitions only. Never acts on a deployment."""
    before = dict(zip(ROLES,(5,3,1,3)))
    current = dict(before)
    changed = []
    for role in ROLES:
        current[role] += 1
        changed.append(role)
        if fail_after == role:
            if uncertain or real_writes:
                return "STOP_RECONCILE",current,tuple(changed)
            for changed_role in reversed(changed):
                current[changed_role] = before[changed_role]
            return "ROLLED_BACK_SIMULATED",current,tuple(changed)
    return "STAGED_SIMULATED",current,tuple(changed)

class Tests(unittest.TestCase):
    def setUp(self):
        manifest = json.dumps({"webapp":{"access":"ANYONE","executeAs":"USER_ACCESSING"}})
        self.active = {("appsscript","JSON"):manifest,("Keep","SERVER_JS"):"original\n",
                       ("Edit","HTML"):"old"}
        self.p = {"version":3,"publishedDigest":digest(self.active),"publishedCount":3,
                  "proposedCount":4,"operations":[
                  {"name":n,"type":t,"baselineSha256":sha(norm(s)),
                   "action":"compare_and_replace_if_changed" if n=="Edit" else "preserve_exact"}
                  for (n,t),s in self.active.items()]+[
                  {"name":"New","type":"SERVER_JS","action":"add_if_absent"}]}
        self.src = {("admin",("Edit","HTML")):"new",("admin",("New","SERVER_JS")):"function example() {}"}

    def prepare(self, **kw):
        return prepare_project("admin",self.p,kw.get("active",self.active),
                               kw.get("editor",self.active),kw.get("version",3),self.src)

    def test_preserve_exact_and_add(self):
        out = self.prepare()
        self.assertEqual(out[("Keep","SERVER_JS")],"original\n")
        self.assertEqual(out[("appsscript","JSON")],self.active[("appsscript","JSON")])
        self.assertEqual(out[("Edit","HTML")],"new")
        self.assertEqual(len(out),4)
        self.assertEqual(len(self.active),3)

    def test_reject_drift(self):
        with self.assertRaisesRegex(ValueError,"active_version_drift"): self.prepare(version=4)
        with self.assertRaisesRegex(ValueError,"published_digest_drift"): self.prepare(active={})
        with self.assertRaisesRegex(ValueError,"editor_drift"): self.prepare(editor={})

    def test_reject_bad_manifest(self):
        with self.assertRaisesRegex(ValueError,"manifest_execution"): validate_manifest("central",self.active[("appsscript","JSON")])
        with self.assertRaisesRegex(ValueError,"explicit_scopes"): validate_manifest("admin",json.dumps({"webapp":{"access":"ANYONE","executeAs":"USER_ACCESSING"},"oauthScopes":["example"]}))

    def test_reject_incomplete_mapping(self):
        self.p["operations"] = [op for op in self.p["operations"] if op["name"]!="Keep"]
        with self.assertRaisesRegex(ValueError,"unaccounted_live_unit"): self.prepare()

    def test_reject_unit_digest_and_existing_addition(self):
        self.p["operations"][1]["baselineSha256"]="0"*64
        with self.assertRaisesRegex(ValueError,"unit_baseline_drift"): self.prepare()
        self.p["operations"][1]["baselineSha256"]=sha(norm(self.active[("Keep","SERVER_JS")]))
        self.p["operations"][-1]["name"]="Keep"
        with self.assertRaisesRegex(ValueError,"addition_already_exists"): self.prepare()

    def test_failures_restore_pointers_only_when_safe(self):
        baseline=dict(zip(ROLES,(5,3,1,3)))
        for role in ROLES:
            status,state,changed=rehearse(fail_after=role)
            self.assertEqual(status,"ROLLED_BACK_SIMULATED")
            self.assertEqual(state,baseline)
            self.assertEqual(changed[-1],role)
            for args in ({"uncertain":True},{"real_writes":True}):
                status,state,_=rehearse(fail_after=role,**args)
                self.assertEqual(status,"STOP_RECONCILE")
                self.assertNotEqual(state,baseline)
        self.assertEqual(rehearse()[0],"STAGED_SIMULATED")

if __name__ == "__main__":
    plan=json.loads((ROOT/"promotion-release-plan.json").read_text())
    _,counts=inspect_plan(plan)
    for role in ROLES:
        old,added,preserved=counts[role]
        print(f"{role}: {old} baseline units, {added} additions, {preserved} exact preserves")
    print("Pinned Git candidate and current files verified; no live snapshot supplied.")
    suite=unittest.defaultTestLoader.loadTestsFromTestCase(Tests)
    result=unittest.TextTestRunner(verbosity=2).run(suite)
    print("OFFLINE ONLY: production release remains blocked; live adapter, private backup, schema/config and live checks outstanding.")
    raise SystemExit(0 if result.wasSuccessful() else 1)
